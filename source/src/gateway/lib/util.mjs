/** Shared small utilities: logging, errors, HTTP body/JSON helpers, CORS. */

export function createLogger(tag) {
  const write = (level, args) => {
    const fn = level === "info" ? console.log : console[level];
    fn(`${new Date().toISOString()} [${tag}]`, ...args);
  };
  return {
    info: (...args) => write("info", args),
    warn: (...args) => write("warn", args),
    error: (...args) => write("error", args),
  };
}

/** IPC/HTTP-level failure: engine not running / restarted / timed out. */
export class EngineUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = "EngineUnavailableError";
    this.code = "ENGINE_UNAVAILABLE";
  }
}

/** The engine processed the request but reported a command-level error. */
export class CommandError extends Error {
  constructor(message) {
    super(message);
    this.name = "CommandError";
    this.code = "COMMAND_ERROR";
  }
}

export class BodyTooLargeError extends Error {
  constructor(limitBytes) {
    super(`request body exceeds limit (${limitBytes} bytes)`);
    this.name = "BodyTooLargeError";
    this.code = "BODY_TOO_LARGE";
  }
}

export function randomId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

export function writeJson(res, status, obj) {
  if (res.writableEnded) return;
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    ...corsHeaders(),
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

/** Read the full request body as a Buffer, enforcing a size limit.
 * On overflow the stream is paused (not destroyed) so the caller can still
 * respond with 413 before the connection closes. */
export function readBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > limitBytes) {
        settled = true;
        chunks.length = 0;
        req.pause();
        reject(new BodyTooLargeError(limitBytes));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });
    req.on("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

export async function parseJsonBody(req, limitBytes) {
  const buf = await readBody(req, limitBytes);
  if (!buf.length) throw new Error("empty JSON body");
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch (err) {
    const e = new Error(`invalid JSON body: ${err.message}`);
    e.code = "BAD_JSON";
    throw e;
  }
}

/** Max queued outbound bytes per WebSocket before the gateway drops a slow client. */
export const WS_MAX_BUFFERED_BYTES = (() => {
  const raw = Number(process.env.BITBURNER_WS_MAX_BUFFERED_BYTES);
  return Number.isFinite(raw) && raw > 0 ? raw : 8 * 1024 * 1024;
})();

/**
 * Send a JSON object over a WebSocket if it is still open.
 * Returns true when the message was handed to the socket, false otherwise.
 * Slow clients whose send buffer exceeds WS_MAX_BUFFERED_BYTES are terminated
 * so broadcasts cannot accumulate unbounded memory.
 */
export function wsSend(ws, obj) {
  if (!ws || ws.readyState !== 1 /* OPEN */) return false;
  const buffered = typeof ws.bufferedAmount === "number" ? ws.bufferedAmount : 0;
  if (buffered > WS_MAX_BUFFERED_BYTES) {
    try {
      if (typeof ws.terminate === "function") ws.terminate();
      else if (typeof ws.close === "function") ws.close(1013, "slow client");
    } catch {
      /* connection already dying */
    }
    return false;
  }
  try {
    ws.send(JSON.stringify(obj));
    return true;
  } catch {
    /* connection dying; ignore */
    return false;
  }
}

/** Collect a stream into lines and call onLine for each complete line. */
export class LinePipe {
  constructor(onLine) {
    this.onLine = onLine;
    this.buf = "";
  }

  write(chunk) {
    this.buf += chunk.toString("utf8");
    let idx;
    while ((idx = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, idx).replace(/\r$/, "");
      this.buf = this.buf.slice(idx + 1);
      if (line.trim()) this.onLine(line);
    }
  }

  flush() {
    if (this.buf.trim()) this.onLine(this.buf.trim());
    this.buf = "";
  }
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Race a promise against a timeout; rejects with EngineUnavailableError. */
export function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new EngineUnavailableError(`${label} timed out after ${ms}ms`)),
      ms,
    );
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
