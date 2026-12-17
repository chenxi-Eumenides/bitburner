// Minimal PROTOCOL.md section-3 engine mock for isolated WebDAV/file-server tests.
const session = "mock-" + Math.random().toString(36).slice(2, 10);
let version = 1;

/** hostname -> { admin: boolean, files: Map<string,string> } */
const servers = new Map([
  ["home", { admin: true, files: new Map([["seed.js", "// seed"], ["dir/inside.txt", "inside"]]) }],
  ["rooted", { admin: true, files: new Map([["remote.js", "// remote"]]) }],
  ["noadmin", { admin: false, files: new Map([["locked.js", "// locked"]]) }],
  ["darkweb", { admin: true, files: new Map([["hidden.js", "// hidden"]]) }],
]);

function jsonMap(files) {
  return { ctor: "JSONMap", data: [...files.entries()].map(([name, content]) => [name, content]) };
}

function buildSnapshot() {
  const serverMap = {};
  for (const [hostname, info] of servers) {
    serverMap[hostname] = {
      data: {
        hostname,
        hasAdminRights: info.admin,
        scripts: jsonMap(info.files),
        textFiles: { ctor: "JSONMap", data: [] },
      },
    };
  }
  return JSON.parse(JSON.stringify({
    protocol: 1,
    gameVersion: "3.0.2-mock",
    version,
    serverTime: Date.now(),
    modules: { player: { money: 1000 }, servers: serverMap },
    terminal: { currDir: "", commandHistory: [], output: [], busy: false },
    meta: { money: 1000 },
  }));
}

const send = (m) => process.send(m);
send({ kind: "ready", session, version, snapshot: buildSnapshot(), state: {} });

process.on("message", (msg) => {
  if (!msg || msg.kind !== "request") return;
  const { id, method, params } = msg;
  const reply = (ok, result, error) =>
    send(ok ? { kind: "response", id, ok, result } : { kind: "response", id, ok: false, error });
  setTimeout(() => {
    switch (method) {
      case "getSnapshot":
        return reply(true, { session, version, snapshot: buildSnapshot(), state: {} });
      case "ping":
        return reply(true, { pong: true });
      case "getStatus":
        return reply(true, { session, version, gameVersion: "3.0.2-mock", engineRunning: true });
      case "command": {
        const { cmdId, type, payload } = params ?? {};
        if (type === "file.write") {
          const { hostname, filename, content } = payload ?? {};
          const server = servers.get(hostname);
          if (!server) return reply(true, { cmdId, ok: false, version, session, error: `Server not found: ${hostname}` });
          if (
            hostname === "rooted" &&
            typeof filename === "string" &&
            filename.split("/").pop().startsWith("fail-")
          ) {
            return reply(true, { cmdId, ok: false, version, session, error: `simulated write failure: ${filename}` });
          }
          if (typeof filename !== "string" || !filename || typeof content !== "string") {
            return reply(true, { cmdId, ok: false, version, session, error: "invalid file.write payload" });
          }
          const overwritten = server.files.has(filename);
          server.files.set(filename, content);
          version += 1;
          return reply(true, { cmdId, ok: true, version, session, result: { overwritten } });
        }
        if (type === "file.delete") {
          const { hostname, filename } = payload ?? {};
          const server = servers.get(hostname);
          if (!server) return reply(true, { cmdId, ok: false, version, session, error: `Server not found: ${hostname}` });
          if (!server.files.has(filename)) {
            return reply(true, { cmdId, ok: false, version, session, error: `File not found: ${filename}` });
          }
          server.files.delete(filename);
          version += 1;
          return reply(true, { cmdId, ok: true, version, session, result: { deleted: true } });
        }
        version += 1;
        return reply(true, { cmdId, ok: true, version, session, result: {} });
      }
      default:
        return reply(false, undefined, "unknown method " + method);
    }
  }, 2);
});
process.on("disconnect", () => process.exit(0));
