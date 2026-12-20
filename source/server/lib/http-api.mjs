/**
 * HTTP API handlers (PROTOCOL.md section 6.2).
 * Every handler receives (req, res) and has fully handled the request.
 * Errors are uniform JSON: { ok: false, error } with a sensible status code.
 */
import {
  BodyTooLargeError,
  CommandError,
  EngineUnavailableError,
  corsHeaders,
  parseJsonBody,
  randomId,
  readBody,
  withTimeout,
  writeJson,
} from "./util.mjs";

const PAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function createApiHandler({ engine, config, log, startedAt }) {
  const gatewayInfo = () => ({
    protocol: 1,
    engineAlive: engine.engineAlive,
    session: engine.session,
    version: engine.version,
    gameVersion: engine.gameVersion ?? null,
    gatewayStartedAt: startedAt,
  });

  const isEngineError = (err) => err instanceof EngineUnavailableError || err instanceof BodyTooLargeError;

  async function apiVersion(req, res) {
    writeJson(res, 200, { ok: true, ...gatewayInfo() });
  }

  async function apiStatus(req, res) {
    if (!engine.engineAlive) {
      writeJson(res, 200, {
        ok: true,
        ...gatewayInfo(),
        player: null,
        servers: null,
        scripts: null,
        save: null,
        note: "engine is starting or restarting",
      });
      return;
    }
    try {
      const status = await withTimeout(engine.request("getStatus"), 15_000, "getStatus");
      writeJson(res, 200, {
        ...status,
        ok: true,
        ...gatewayInfo(),
        engineRunning: status.engineRunning ?? true,
      });
    } catch (err) {
      if (isEngineError(err)) {
        writeJson(res, 200, {
          ok: true,
          ...gatewayInfo(),
          engineAlive: engine.engineAlive,
          degraded: true,
          error: err.message,
          player: null,
          servers: null,
          scripts: null,
          save: null,
        });
      } else {
        writeJson(res, 500, { ok: false, error: err.message, ...gatewayInfo() });
      }
    }
  }

  async function apiState(req, res) {
    try {
      const snap = await withTimeout(engine.request("getSnapshot"), 60_000, "getSnapshot");
      writeJson(res, 200, {
        ok: true,
        session: snap?.session ?? engine.session,
        version: snap?.version ?? engine.version,
        snapshot: snap?.snapshot ?? null,
      });
    } catch (err) {
      if (isEngineError(err)) writeJson(res, 503, { ok: false, error: err.message, ...gatewayInfo() });
      else writeJson(res, 500, { ok: false, error: err.message, ...gatewayInfo() });
    }
  }

  async function apiSnapshots(req, res) {
    try {
      const result = await withTimeout(engine.request("listSnapshots"), 15_000, "listSnapshots");
      writeJson(res, 200, { ok: true, snapshots: result?.snapshots ?? [] });
    } catch (err) {
      if (isEngineError(err)) writeJson(res, 503, { ok: false, error: err.message });
      else writeJson(res, 500, { ok: false, error: err.message });
    }
  }

  async function apiCommand(req, res) {
    let body;
    try {
      body = await parseJsonBody(req, config.bodyLimitBytes);
    } catch (err) {
      if (err instanceof BodyTooLargeError) return writeJson(res, 413, { ok: false, error: err.message });
      return writeJson(res, 400, { ok: false, error: err.message });
    }
    if (!body || typeof body !== "object" || typeof body.type !== "string" || !body.type.trim()) {
      return writeJson(res, 400, { ok: false, error: "missing or invalid command type (string required)" });
    }
    const cmdId = typeof body.cmdId === "string" && body.cmdId ? body.cmdId : randomId("cmd");
    const params = {
      cmdId,
      type: body.type,
      payload: body.payload ?? {},
      includeSnapshot: body.sync === true,
    };
    if (body.baseVersion !== undefined) params.baseVersion = body.baseVersion;
    // Browser pages identify themselves so modal events can be routed back to
    // them. External API callers omit the header -> no origin -> their modal
    // events are delivered to no browser page.
    const rawPageId = req.headers["x-bitburner-page-id"];
    const pageId = Array.isArray(rawPageId) ? rawPageId[0] : rawPageId;
    if (typeof pageId === "string" && PAGE_ID_PATTERN.test(pageId)) params.origin = pageId;
    try {
      const result = await engine.request("command", params);
      const out = {
        ok: result?.ok !== false,
        cmdId,
        session: result?.session ?? engine.session,
        version: result?.version ?? engine.version,
      };
      if (result?.result !== undefined) out.result = result.result;
      if (result?.error) out.error = result.error;
      if (!out.ok && !out.error) out.error = "command failed";
      if (result?.snapshot != null) out.snapshot = result.snapshot;
      writeJson(res, 200, out);
    } catch (err) {
      if (err instanceof CommandError) {
        writeJson(res, 200, {
          ok: false,
          cmdId,
          error: err.message,
          session: engine.session,
          version: engine.version,
        });
      } else if (isEngineError(err)) {
        writeJson(res, 503, { ok: false, cmdId, error: err.message });
      } else {
        writeJson(res, 500, { ok: false, cmdId, error: err.message });
      }
    }
  }

  async function apiDomain(req, res, domainName) {
    try {
      const snap = await withTimeout(engine.request("getSnapshot"), 60_000, "getSnapshot");
      const snapshot = snap?.snapshot;
      const data = extractPublicDomain(snapshot, domainName);
      if (data === undefined) {
        writeJson(res, 404, { ok: false, error: `unknown domain: ${domainName}` });
        return;
      }
      writeJson(res, 200, {
        ok: true,
        session: snap?.session ?? engine.session,
        version: snap?.version ?? engine.version,
        domain: { name: domainName, data },
      });
    } catch (err) {
      if (isEngineError(err)) writeJson(res, 503, { ok: false, error: err.message });
      else writeJson(res, 500, { ok: false, error: err.message });
    }
  }

  async function engineQuery(name, params) {
    return withTimeout(engine.request("query", { name, params }), 60_000, `query:${name}`);
  }

  async function apiQuery(req, res) {
    let body;
    try {
      body = await parseJsonBody(req, 1024 * 1024);
    } catch (err) {
      if (err instanceof BodyTooLargeError) return writeJson(res, 413, { ok: false, error: err.message });
      return writeJson(res, 400, { ok: false, error: err.message });
    }
    if (!body || typeof body !== "object" || typeof body.name !== "string" || !body.name.trim()) {
      return writeJson(res, 400, { ok: false, error: "missing or invalid query name (string required)" });
    }
    try {
      const result = await engineQuery(body.name, body.params ?? {});
      writeJson(res, 200, {
        ok: true,
        query: body.name,
        result: result?.result,
        session: result?.session ?? engine.session,
        version: result?.version ?? engine.version,
      });
    } catch (err) {
      if (err instanceof CommandError) writeJson(res, 200, { ok: false, error: err.message });
      else if (isEngineError(err)) writeJson(res, 503, { ok: false, error: err.message });
      else writeJson(res, 500, { ok: false, error: err.message });
    }
  }

  async function apiFiles(req, res, query) {
    const hostname = query.get("hostname") ?? query.get("server") ?? "";
    if (!hostname) return writeJson(res, 400, { ok: false, error: "missing hostname query parameter" });
    try {
      const result = await engineQuery("file.list", { hostname });
      writeJson(res, 200, {
        ok: true,
        session: result?.session ?? engine.session,
        version: result?.version ?? engine.version,
        result: result?.result,
      });
    } catch (err) {
      if (err instanceof CommandError) writeJson(res, 200, { ok: false, error: err.message });
      else if (isEngineError(err)) writeJson(res, 503, { ok: false, error: err.message });
      else writeJson(res, 500, { ok: false, error: err.message });
    }
  }

  async function apiFile(req, res, query) {
    const hostname = query.get("hostname") ?? query.get("server") ?? "";
    const filename = query.get("filename") ?? query.get("file") ?? "";
    if (!hostname || !filename) {
      return writeJson(res, 400, { ok: false, error: "hostname and filename query parameters are required" });
    }
    try {
      const result = await engineQuery("file.read", { hostname, filename });
      writeJson(res, 200, {
        ok: true,
        session: result?.session ?? engine.session,
        version: result?.version ?? engine.version,
        result: result?.result,
      });
    } catch (err) {
      if (err instanceof CommandError) writeJson(res, 200, { ok: false, error: err.message });
      else if (isEngineError(err)) writeJson(res, 503, { ok: false, error: err.message });
      else writeJson(res, 500, { ok: false, error: err.message });
    }
  }

  async function apiDefinitions(req, res) {
    try {
      const result = await engineQuery("definitions.get", {});
      const definitions = result?.result?.definitions;
      if (typeof definitions !== "string") {
        writeJson(res, 500, { ok: false, error: "definitions unavailable" });
        return;
      }
      res.writeHead(200, {
        ...corsHeaders(),
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache",
      });
      res.end(definitions);
    } catch (err) {
      if (err instanceof CommandError) writeJson(res, 200, { ok: false, error: err.message });
      else if (isEngineError(err)) writeJson(res, 503, { ok: false, error: err.message });
      else writeJson(res, 500, { ok: false, error: err.message });
    }
  }

  async function apiExportSave(req, res, query) {
    const asBase64 = query.get("base64") === "1";
    try {
      const result = await withTimeout(engine.request("exportSave"), 60_000, "exportSave");
      const { binary = false, saveBase64 = "", fileName } = result ?? {};
      if (asBase64) {
        writeJson(res, 200, { ok: true, binary: !!binary, saveBase64, fileName: fileName ?? null });
        return;
      }
      const buf = Buffer.from(saveBase64, "base64");
      const safeName = String(fileName ?? "bitburnerSave.json.gz")
        .replace(/[^\w.\-]+/g, "_")
        .slice(0, 120) || "bitburnerSave.json.gz";
      res.writeHead(200, {
        ...corsHeaders(),
        "Content-Type": binary ? "application/gzip" : "text/plain; charset=utf-8",
        "Content-Length": buf.length,
        "Content-Disposition": `attachment; filename="${safeName}"`,
      });
      res.end(buf);
    } catch (err) {
      if (isEngineError(err)) writeJson(res, 503, { ok: false, error: err.message });
      else writeJson(res, 500, { ok: false, error: err.message });
    }
  }

  async function apiImportSave(req, res) {
    let payload;
    try {
      const contentType = String(req.headers["content-type"] ?? "").toLowerCase();
      if (contentType.includes("application/json")) {
        const body = await parseJsonBody(req, config.bodyLimitBytes);
        payload = { binary: body?.binary === true };
        if (typeof body?.saveBase64 === "string") payload.saveBase64 = body.saveBase64;
        if (typeof body?.saveText === "string") payload.saveText = body.saveText;
        if (!payload.saveBase64 && !payload.saveText) {
          return writeJson(res, 400, { ok: false, error: "missing saveBase64 or saveText" });
        }
      } else {
        const buf = await readBody(req, config.bodyLimitBytes);
        if (!buf.length) return writeJson(res, 400, { ok: false, error: "empty request body" });
        if (buf[0] === 0x1f && buf[1] === 0x8b) {
          // official .json.gz raw bytes
          payload = { saveBase64: buf.toString("base64"), binary: true };
        } else {
          // raw base64 text (or plain save JSON text, engine validates)
          payload = { saveBase64: buf.toString("utf8").trim(), binary: false };
        }
      }
      const result = await engine.request("command", {
        cmdId: randomId("import"),
        type: "game.import",
        payload,
      });
      // The engine replies, then exits; the gateway restarts it and broadcasts
      // the new session snapshot. The HTTP response may arrive before that.
      if (result?.ok === false) {
        writeJson(res, 200, { ok: false, error: result.error ?? "import failed" });
      } else {
        writeJson(res, 200, {
          ok: true,
          restarting: true,
          session: result?.session ?? engine.session,
          version: result?.version ?? engine.version,
        });
      }
    } catch (err) {
      if (err instanceof BodyTooLargeError) return writeJson(res, 413, { ok: false, error: err.message });
      if (err instanceof CommandError) return writeJson(res, 200, { ok: false, error: err.message });
      if (isEngineError(err)) return writeJson(res, 503, { ok: false, error: err.message });
      writeJson(res, 500, { ok: false, error: err.message });
    }
  }

  async function apiRestoreSave(req, res) {
    let body;
    try {
      body = await parseJsonBody(req, 64 * 1024);
    } catch (err) {
      if (err instanceof BodyTooLargeError) return writeJson(res, 413, { ok: false, error: err.message });
      return writeJson(res, 400, { ok: false, error: err.message });
    }
    const index = body?.index;
    if (!Number.isInteger(index) || index < 1 || index > 3) {
      return writeJson(res, 400, { ok: false, error: "index must be an integer in 1..3" });
    }
    try {
      const result = await engine.request("command", {
        cmdId: randomId("restore"),
        type: "game.restoreSnapshot",
        payload: { index },
      });
      if (result?.ok === false) {
        writeJson(res, 200, { ok: false, error: result.error ?? "restore failed" });
      } else {
        writeJson(res, 200, {
          ok: true,
          restarting: true,
          session: result?.session ?? engine.session,
          version: result?.version ?? engine.version,
        });
      }
    } catch (err) {
      if (err instanceof CommandError) return writeJson(res, 200, { ok: false, error: err.message });
      if (isEngineError(err)) return writeJson(res, 503, { ok: false, error: err.message });
      writeJson(res, 500, { ok: false, error: err.message });
    }
  }

  return async function handleApi(req, res, pathname, query) {
    try {
      if (pathname === "/api/version") {
        if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(res);
        return await apiVersion(req, res);
      }
      if (pathname === "/api/status") {
        if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(res);
        return await apiStatus(req, res);
      }
      if (pathname === "/api/state") {
        if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(res);
        return await apiState(req, res);
      }
      if (pathname === "/api/snapshots") {
        if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(res);
        return await apiSnapshots(req, res);
      }
      if (pathname === "/api/command" || pathname === "/api/action") {
        if (req.method !== "POST") return methodNotAllowed(res, "POST");
        return await apiCommand(req, res);
      }
      if (pathname === "/api/query") {
        if (req.method !== "POST") return methodNotAllowed(res, "POST");
        return await apiQuery(req, res);
      }
      if (pathname === "/api/files") {
        if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(res);
        return await apiFiles(req, res, query);
      }
      if (pathname === "/api/file") {
        if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(res);
        return await apiFile(req, res, query);
      }
      if (pathname === "/api/definitions") {
        if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(res);
        return await apiDefinitions(req, res);
      }
      if (pathname.startsWith("/api/domains/")) {
        if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(res);
        const domainName = decodeURIComponent(pathname.slice("/api/domains/".length));
        return await apiDomain(req, res, domainName);
      }
      if (pathname === "/api/save/export") {
        if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(res);
        return await apiExportSave(req, res, query);
      }
      if (pathname === "/api/save/import") {
        if (req.method !== "POST") return methodNotAllowed(res, "POST");
        return await apiImportSave(req, res);
      }
      if (pathname === "/api/save/restore") {
        if (req.method !== "POST") return methodNotAllowed(res, "POST");
        return await apiRestoreSave(req, res);
      }
      writeJson(res, 404, { ok: false, error: `unknown API path: ${pathname}` });
    } catch (err) {
      log.error(`api handler error on ${pathname}: ${err?.stack || err}`);
      if (!res.writableEnded) writeJson(res, 500, { ok: false, error: "internal gateway error" });
    }
  };

  function methodNotAllowed(res, allow = "GET,HEAD") {
    res.writeHead(405, { ...corsHeaders(), "Content-Type": "application/json; charset=utf-8", Allow: allow });
    res.end(JSON.stringify({ ok: false, error: "method not allowed" }));
  }
}

/** Public domain name -> snapshot field mapping for GET /api/domains/:name. */
const DOMAIN_FIELDS = {
  player: ["modules", "player"],
  servers: ["modules", "servers"],
  companies: ["modules", "companies"],
  factions: ["modules", "factions"],
  aliases: ["modules", "aliases"],
  globalAliases: ["modules", "globalAliases"],
  stockMarket: ["modules", "stockMarket"],
  market: ["modules", "stockMarket"],
  settings: ["modules", "settings"],
  gangs: ["modules", "gangs"],
  staneksGift: ["modules", "staneksGift"],
  go: ["modules", "go"],
  darknet: ["modules", "darknet"],
  infiltrations: ["modules", "infiltrations"],
  terminal: ["terminal"],
  tutorial: ["tutorial"],
  activeScripts: ["activeScripts"],
  scripts: ["activeScripts"],
  runtime: ["runtime"],
  meta: ["meta"],
};

function extractPublicDomain(snapshot, domainName) {
  if (!snapshot || typeof snapshot !== "object") return undefined;
  if (domainName === "core") {
    return {
      protocol: snapshot.protocol,
      gameVersion: snapshot.gameVersion,
      serverTime: snapshot.serverTime,
      meta: snapshot.meta,
      runtime: snapshot.runtime,
      tutorial: snapshot.tutorial,
    };
  }
  if (!Object.hasOwn(DOMAIN_FIELDS, domainName)) return undefined;
  let value = snapshot;
  for (const part of DOMAIN_FIELDS[domainName]) {
    if (!value || typeof value !== "object") return undefined;
    value = value[part];
  }
  return value;
}
