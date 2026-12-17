/**
 * Remote API compatibility channel (PROTOCOL.md section 6.2, task spec 4).
 *
 * Served on WS path /remote-api of the main port and on a dedicated
 * REMOTE_API_PORT WS server. Incoming text JSON {id, method, params} is
 * forwarded to the engine as command type "remoteApi.request"; the engine
 * result is returned in the official RFA envelope:
 *   success: { jsonrpc: "2.0", id, result }
 *   failure: { jsonrpc: "2.0", id, error }
 */
import { CommandError, randomId, wsSend } from "./util.mjs";

const MAX_MESSAGE_BYTES = 10 * 1024 * 1024;

export function createRemoteApiHandler({ engine, log }) {
  return function handleConnection(ws) {
    ws.on("message", (data) => {
      try {
        if (data.length > MAX_MESSAGE_BYTES) {
          reply(ws, null, { error: "message too large" });
          return;
        }
        const text = typeof data === "string" ? data : data.toString("utf8");
        let msg;
        try {
          msg = JSON.parse(text);
        } catch {
          reply(ws, null, { error: `invalid JSON: ${text.slice(0, 80)}` });
          return;
        }
        const id = msg && typeof msg === "object" && msg.id !== undefined ? msg.id : null;
        if (!msg || typeof msg !== "object" || typeof msg.method !== "string" || !msg.method.trim()) {
          reply(ws, id, { error: "missing or invalid method" });
          return;
        }
        const payload = {
          method: msg.method,
          params: msg.params ?? {},
          requestId: msg.id,
        };
        engine
          .request(
            "command",
            { cmdId: randomId("rfa"), type: "remoteApi.request", payload },
            { timeoutMs: 120_000 },
          )
          .then((result) => {
            wsSend(ws, normalizeRfaResult(id, result));
          })
          .catch((err) => {
            if (err instanceof CommandError) {
              reply(ws, id, { error: err.message });
            } else {
              reply(ws, id, { error: `remote api unavailable: ${err.message}` });
            }
          });
      } catch (err) {
        log.error(`remote api handler error: ${err?.stack || err}`);
        reply(ws, null, { error: "internal gateway error" });
      }
    });
  };

  function reply(ws, id, fields) {
    wsSend(ws, { jsonrpc: "2.0", id, ...fields });
  }
}

/**
 * Normalize the engine command result into an official RFA response object.
 * Accepted shapes:
 *   - command envelope:   { cmdId, ok, version, session, result: <RFA response or value> }
 *   - full RFA envelope:  { jsonrpc: "2.0", id, result|error }
 *   - bare wrapper:       { result } or { error }
 *   - raw result value:   string / number / array / object
 */
function normalizeRfaResult(id, result) {
  let inner = result;
  if (
    inner &&
    typeof inner === "object" &&
    !Array.isArray(inner) &&
    !("jsonrpc" in inner) &&
    "ok" in inner &&
    "result" in inner &&
    ("cmdId" in inner || "version" in inner || "session" in inner)
  ) {
    inner = inner.result; // unwrap the command envelope
  }
  if (inner && typeof inner === "object" && inner.jsonrpc === "2.0") {
    if (inner.error !== undefined) return { jsonrpc: "2.0", id, error: inner.error };
    if (inner.result !== undefined) return { jsonrpc: "2.0", id, result: inner.result };
  }
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    const keys = Object.keys(inner);
    if (keys.length === 1 && keys[0] === "error") return { jsonrpc: "2.0", id, error: inner.error };
    if (keys.length === 1 && keys[0] === "result") return { jsonrpc: "2.0", id, result: inner.result };
  }
  return { jsonrpc: "2.0", id, result: inner };
}
