/**
 * Optional external file server (BITBURNER_FILE_SERVER=1).
 *
 * Exposes the game's server-side scripts/text files as a small HTTP file API
 * on the main gateway port (default path /files). It is NOT a host-filesystem
 * mount: reads come from the authoritative view snapshot, writes/deletes go
 * through the same engine FIFO command queue as the game UI/API
 * (file.write / file.delete), so edits are validated and broadcast to all
 * clients. Disabled unless BITBURNER_FILE_SERVER=1.
 *
 * Endpoints (all accept ?server=home; default home):
 *   GET    /files?server=home            list {path, kind, size}
 *   GET    /files/<path>?server=home     read raw text
 *   PUT    /files/<path>?server=home     write raw body (text/plain)
 *   POST   /files/<path>?server=home     alias of PUT
 *   DELETE /files/<path>?server=home     delete file
 *
 * Optional token: set BITBURNER_FILE_TOKEN; then requests must send
 * `Authorization: Bearer <token>` or `X-Bitburner-File-Token: <token>`.
 */
import { randomId, writeJson, readBody, BodyTooLargeError, EngineUnavailableError, CommandError, corsHeaders } from "./util.mjs";
import { isFileAuthorized } from "./file-auth.mjs";

const FILE_SERVER_PREFIX = "/files";

function decodeFilePath(pathname) {
  const raw = pathname.slice(FILE_SERVER_PREFIX.length).replace(/^\/+/, "");
  if (raw === "") return { ok: true, filePath: "" };
  let segments;
  try {
    segments = raw.split("/").map((part) => decodeURIComponent(part));
  } catch {
    return { ok: false, error: "invalid URL encoding in file path" };
  }
  if (
    segments.some(
      (part) =>
        part === "" ||
        part === "." ||
        part === ".." ||
        part.includes("/") ||
        part.includes("\0"),
    )
  ) {
    return { ok: false, error: "invalid file path" };
  }
  return { ok: true, filePath: segments.join("/") };
}

export function jsonMapEntries(mapLike) {
  if (!mapLike) return [];
  if (Array.isArray(mapLike.data)) return mapLike.data;
  if (Array.isArray(mapLike)) return mapLike;
  if (mapLike.ctor === "JSONMap" && Array.isArray(mapLike.data)) return mapLike.data;
  return [];
}

export function fileContentFromValue(value) {
  if (typeof value === "string") return value;
  const data = value?.data;
  if (data && typeof data === "object") {
    if (typeof data.code === "string") return data.code;
    if (typeof data.content === "string") return data.content;
  }
  if (typeof value?.code === "string") return value.code;
  if (typeof value?.content === "string") return value.content;
  return "";
}

export function getServerData(snapshot, serverName) {
  const server = snapshot?.modules?.servers?.[serverName];
  if (!server) return null;
  return server.data ?? server;
}

export function listServerFiles(serverData) {
  const files = [];
  for (const [filename, value] of jsonMapEntries(serverData.scripts)) {
    const content = fileContentFromValue(value);
    files.push({ path: String(filename), kind: "script", size: Buffer.byteLength(content, "utf8") });
  }
  for (const [filename, value] of jsonMapEntries(serverData.textFiles)) {
    const content = fileContentFromValue(value);
    files.push({ path: String(filename), kind: "text", size: Buffer.byteLength(content, "utf8") });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return files;
}

export function readFileFromSnapshot(snapshot, serverName, filePath) {
  const serverData = getServerData(snapshot, serverName);
  if (!serverData) return null;
  for (const [filename, value] of [
    ...jsonMapEntries(serverData.scripts),
    ...jsonMapEntries(serverData.textFiles),
  ]) {
    if (String(filename) === filePath) return fileContentFromValue(value);
  }
  return null;
}

export function createFileServerHandler({ engine, config, log }) {
  const token = typeof config.fileServerToken === "string" ? config.fileServerToken : "";

  async function ensureAuthorized(req, res) {
    if (isFileAuthorized(req, token)) return true;
    writeJson(res, 401, { ok: false, error: "file server token required" });
    return false;
  }

  async function sendCommand(type, payload) {
    const result = await engine.request("command", {
      cmdId: randomId("fs"),
      type,
      payload,
    });
    if (result?.ok === false) throw new CommandError(result.error ?? `${type} failed`);
    return result;
  }

  return async function handleFileRequest(req, res, pathname, query) {
    try {
      if (!(await ensureAuthorized(req, res))) return;

      const serverName = (query.get("server") || "home").trim() || "home";
      const decoded = decodeFilePath(pathname);
      if (!decoded.ok) return writeJson(res, 400, { ok: false, error: decoded.error });
      const filePath = decoded.filePath;
      const method = req.method ?? "GET";

      if (filePath === "") {
        if (method !== "GET" && method !== "HEAD") {
          return writeJson(res, 405, { ok: false, error: "use GET /files for listing or /files/<path> for file operations" });
        }
        const snap = await engine.request("getSnapshot");
        const snapshot = snap?.snapshot ?? snap;
        const serverData = getServerData(snapshot, serverName);
        if (!serverData) return writeJson(res, 404, { ok: false, error: `server not found: ${serverName}` });
        const files = listServerFiles(serverData);
        return writeJson(res, 200, {
          ok: true,
          server: serverName,
          version: snapshot?.version ?? snap?.version ?? engine.version,
          files,
        });
      }

      if (method === "GET" || method === "HEAD") {
        const snap = await engine.request("getSnapshot");
        const snapshot = snap?.snapshot ?? snap;
        const serverData = getServerData(snapshot, serverName);
        if (!serverData) return writeJson(res, 404, { ok: false, error: `server not found: ${serverName}` });
        const content = readFileFromSnapshot(snapshot, serverName, filePath);
        if (content === null) return writeJson(res, 404, { ok: false, error: `file not found: ${filePath}` });
        const body = Buffer.from(content, "utf8");
        res.writeHead(200, {
          ...corsHeaders(),
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Length": body.length,
          "X-Bitburner-Server": serverName,
          "X-Bitburner-File": encodeURIComponent(filePath),
          "X-Bitburner-Version": String(snap?.version ?? snapshot?.version ?? engine.version),
        });
        res.end(method === "HEAD" ? undefined : body);
        return;
      }

      if (method === "PUT" || method === "POST") {
        let body;
        try {
          body = await readBody(req, config.bodyLimitBytes);
        } catch (err) {
          if (err instanceof BodyTooLargeError) return writeJson(res, 413, { ok: false, error: err.message });
          throw err;
        }
        const content = body.toString("utf8");
        const result = await sendCommand("file.write", { hostname: serverName, filename: filePath, content });
        return writeJson(res, 200, {
          ok: true,
          server: serverName,
          path: filePath,
          bytes: body.length,
          overwritten: result?.result?.overwritten === true,
          version: result?.version ?? engine.version,
          session: result?.session ?? engine.session,
        });
      }

      if (method === "DELETE") {
        const result = await sendCommand("file.delete", { hostname: serverName, filename: filePath });
        return writeJson(res, 200, {
          ok: true,
          server: serverName,
          path: filePath,
          deleted: result?.result?.deleted === true,
          version: result?.version ?? engine.version,
          session: result?.session ?? engine.session,
        });
      }

      return writeJson(res, 405, { ok: false, error: `unsupported method: ${method}` });
    } catch (err) {
      if (err instanceof CommandError) return writeJson(res, 400, { ok: false, error: err.message });
      if (err instanceof EngineUnavailableError) return writeJson(res, 503, { ok: false, error: err.message });
      log?.error?.(`file server error: ${err?.stack || err}`);
      return writeJson(res, 500, { ok: false, error: err?.message ?? String(err) });
    }
  };
}
