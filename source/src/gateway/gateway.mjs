/**
 * Gateway: HTTP + WebSocket + static pages. Owns no game state; everything
 * flows through the EngineManager IPC requests.
 */
import http from "node:http";
import { createRequire } from "node:module";
import { corsHeaders } from "./lib/util.mjs";
import { createApiHandler } from "./lib/http-api.mjs";
import { createStaticHandler } from "./lib/static-handler.mjs";
import { SyncHub } from "./lib/sync-hub.mjs";
import { createFileServerHandler } from "./lib/file-server.mjs";
import { createWebdavHandler } from "./lib/webdav/index.mjs";

function loadWs() {
  // Resolves from the gateway's own layout: source/node_modules in development,
  // <release>/node_modules in the packaged release.
  const require = createRequire(import.meta.url);
  const ws = require("ws");
  return ws.WebSocketServer ?? ws.Server;
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });
}

export class Gateway {
  constructor({ config, engine, log }) {
    this.config = config;
    this.engine = engine;
    this.log = log;
    this.startedAt = Date.now();
    this.closing = false;

    const WSServer = loadWs();
    this.WSServer = WSServer;

    this.syncHub = new SyncHub({ engine, log });
    this.apiHandler = createApiHandler({ engine, config, log, startedAt: this.startedAt });
    this.staticHandler = createStaticHandler({ ...config, log });
    this.fileHandler = createFileServerHandler({ engine, config, log });
    this.davHandler = createWebdavHandler({ engine, config, log });

    this.server = null;
    this.wsSyncServer = null;
  }

  async start() {
    const { port, host } = this.config;

    this.wsSyncServer = new this.WSServer({ noServer: true });
    this.wsSyncServer.on("connection", (ws, req) => this.syncHub.addClient(ws, req));

    this.server = http.createServer((req, res) => {
      this._onRequest(req, res).catch((err) => {
        this.log.error(`request handler error: ${err?.stack || err}`);
        if (!res.writableEnded) {
          res.writeHead(500, { ...corsHeaders(), "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "internal gateway error" }));
        }
      });
    });
    this.server.on("upgrade", (req, socket, head) => this._onUpgrade(req, socket, head));

    await listen(this.server, port, host);
    this.log.info(`gateway listening on http://${host}:${port} (ws: /ws; static /)`);
    if (this.config.fileServerEnabled) {
      this.log.info(
        `optional file server enabled at http://${host}:${port}/files (REST) and /dav (WebDAV)` +
          ` workspace=${this.config.workspaceDir}` +
          (this.config.fileServerToken ? " (token required)" : " (no token)"),
      );
    }
  }

  async _onRequest(req, res) {
    const url = new URL(req.url ?? "/", "http://gateway.local");
    const pathname = url.pathname;

    const isFileServerPath =
      pathname === "/files" ||
      pathname.startsWith("/files/") ||
      pathname === "/dav" ||
      pathname.startsWith("/dav/");
    if (isFileServerPath && !this.config.fileServerEnabled) {
      res.writeHead(403, { ...corsHeaders(), "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: false,
          error: "optional file server is disabled (set fileServer.enabled=true in config.json and restart)",
        }),
      );
      return;
    }

    // WebDAV handles its own OPTIONS (DAV headers), so dispatch it before
    // the generic CORS OPTIONS shortcut below.
    if (
      this.config.fileServerEnabled &&
      (pathname === "/dav" || pathname.startsWith("/dav/"))
    ) {
      await this.davHandler(req, res, pathname);
      return;
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders());
      res.end();
      return;
    }

    if (pathname === "/ws") {
      // Plain HTTP hit on a websocket endpoint.
      res.writeHead(426, { ...corsHeaders(), "Content-Type": "text/plain; charset=utf-8" });
      res.end("websocket connection required\n");
      return;
    }

    if (pathname === "/api" || pathname.startsWith("/api/")) {
      await this.apiHandler(req, res, pathname, url.searchParams);
      return;
    }

    if (
      this.config.fileServerEnabled &&
      (pathname === "/files" || pathname.startsWith("/files/"))
    ) {
      await this.fileHandler(req, res, pathname, url.searchParams);
      return;
    }

    this.staticHandler(req, res, pathname);
  }

  _onUpgrade(req, socket, head) {
    let pathname = "/";
    try {
      pathname = new URL(req.url ?? "/", "http://gateway.local").pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname === "/ws") {
      this.wsSyncServer.handleUpgrade(req, socket, head, (ws) => this.wsSyncServer.emit("connection", ws, req));
    } else {
      socket.destroy();
    }
  }

  async shutdown() {
    if (this.closing) return;
    this.closing = true;
    this.log.info("gateway: closing HTTP/WS servers...");
    this.syncHub.closeAll();
    const closes = [];
    if (this.server) closes.push(closeServer(this.server));
    for (const wsServer of [this.wsSyncServer]) {
      if (wsServer) {
        closes.push(
          new Promise((resolve) => {
            wsServer.close(() => resolve());
            // Do not wait for stubborn sockets forever.
            setTimeout(resolve, 2000).unref();
          }),
        );
      }
    }
    await Promise.allSettled(closes);
    this.log.info("gateway: closed");
  }
}

function closeServer(server) {
  return new Promise((resolve) => {
    server.close(() => resolve());
    setTimeout(resolve, 2000).unref();
    // Destroy keep-alive sockets so shutdown is quick.
    for (const socket of server.connections ?? []) socket?.destroy?.();
  });
}
