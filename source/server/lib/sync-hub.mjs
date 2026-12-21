/**
 * SyncHub: /ws main sync channel (PROTOCOL.md section 6.1).
 *
 * - On connect, the client gets the full snapshot immediately (from cache or a
 *   shared getSnapshot request). While waiting, sync messages are buffered
 *   per client; after the snapshot is sent only syncs of the same session with
 *   version > snapshot.version are flushed (stale ones are dropped).
 * - Engine "sync" broadcasts become {type:"patch"} messages; a sync that
 *   carries a full snapshot becomes a {type:"snapshot"} message instead.
 * - Engine "ready" (new session) makes EVERY client reset to a fresh snapshot.
 * - Commands are forwarded to the engine in arrival order (IPC send is
 *   synchronous per message; no per-command serialization deadlock).
 */
import { randomId, wsSend } from "./util.mjs";

const MAX_PENDING_BUFFER = 1000;
const PAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export class SyncHub {
  constructor({ engine, log }) {
    this.engine = engine;
    this.log = log;
    /** @type {Set<{id:string, ws, pending, buffer, alive}>} */
    this.clients = new Set();
    this.clientSeq = 0;

    engine.on("sync", (msg) => this._onEngineSync(msg));
    engine.on("ready", (msg) => this._onEngineReady(msg));
    engine.on("snapshot", (res) => this._onEngineSnapshot(res));
    engine.on("exit", () => this.log.info("engine exited; WS clients keep waiting for a new session snapshot"));
  }

  addClient(ws, req) {
    const id = this._resolveClientId(req);
    const client = { id, ws, pending: false, buffer: [], alive: true };
    this.clients.add(client);
    ws.on("close", () => this._drop(client));
    ws.on("error", () => this._drop(client));
    ws.on("message", (data) => {
      try {
        this._onClientMessage(client, data);
      } catch (err) {
        this.log.error(`ws message handler error: ${err?.stack || err}`);
        wsSend(ws, { type: "error", error: "internal gateway error while handling message" });
      }
    });

    // Always request a fresh snapshot for a new connection. The gateway-level
    // cache is not kept up to date by incremental patches, so pairing it with
    // the current version would send stale state under a newer version.
    client.pending = true;
    client.buffer = [];
    this.engine.ensureSnapshot().catch((err) => {
      if (client.alive) this.log.warn(`initial getSnapshot failed: ${err.message}; waiting for engine ready`);
    });
    return client;
  }

  _resolveClientId(req) {
    let pageId = null;
    try {
      const rawUrl = typeof req?.url === "string" ? req.url : "";
      if (rawUrl) pageId = new URL(rawUrl, "http://localhost").searchParams.get("pageId");
    } catch {
      pageId = null;
    }
    if (typeof pageId === "string" && PAGE_ID_PATTERN.test(pageId)) {
      let conflict = false;
      for (const client of this.clients) {
        if (client.id === pageId) {
          conflict = true;
          break;
        }
      }
      if (!conflict) return pageId;
    }
    let fallback;
    do {
      fallback = `ws-${++this.clientSeq}`;
    } while ([...this.clients].some((client) => client.id === fallback));
    return fallback;
  }

  _drop(client) {
    client.alive = false;
    client.buffer = [];
    this.clients.delete(client);
  }

  _sendSnapshot(client, session, version, snapshot) {
    if (!client.alive) return;
    if (snapshot == null) {
      client.pending = true;
      this.engine.ensureSnapshot().catch(() => {});
      return;
    }
    wsSend(client.ws, { type: "snapshot", session, version, snapshot });
    client.pending = false;
    const stale = client.buffer;
    client.buffer = [];
    for (const msg of stale) {
      if (msg.session === session && typeof msg.version === "number" && msg.version > version) {
        this._forwardSync(client, msg);
      }
    }
  }

  _forwardSync(client, msg) {
    if (!client.alive) return;
    if (msg.snapshot != null) {
      wsSend(client.ws, { type: "snapshot", session: msg.session, version: msg.version, snapshot: msg.snapshot });
      return;
    }
    // UI navigation events are targeted to the client whose command caused
    // them (client route is local state). State patches and broadcast events
    // still reach every client. Send an empty patch to non-target clients so
    // version numbers stay contiguous and they don't trigger a resync.
    const events = (msg.events ?? [])
      .filter((event) => {
        if (!event) return true;
        // Modal events are strictly point-to-point: only the page that owns
        // the command (or work) is allowed to display them. Events without an
        // origin (e.g. from external APIs or game ticks) reach nobody.
        if (event.type === "alert" || event.type === "dialog" || event.type === "buiOpen") {
          return event.origin === client.id;
        }
        return !event.origin || event.origin === client.id;
      })
      .map((event) => {
        if (!event || typeof event !== "object" || !("origin" in event)) return event;
        const { origin: _origin, ...rest } = event;
        return rest;
      });
    wsSend(client.ws, {
      type: "patch",
      session: msg.session,
      version: msg.version,
      patches: msg.patches ?? [],
      events,
    });
  }

  _onEngineSync(msg) {
    for (const client of this.clients) {
      if (client.pending) {
        client.buffer.push(msg);
        if (client.buffer.length > MAX_PENDING_BUFFER) client.buffer.shift();
      } else {
        this._forwardSync(client, msg);
      }
    }
  }

  /** New engine session: every client resets with the fresh full snapshot. */
  _onEngineReady(msg) {
    this.log.info(`broadcasting new session snapshot to ${this.clients.size} WS clients`);
    for (const client of this.clients) {
      client.buffer = [];
      if (msg.snapshot != null) {
        this._sendSnapshot(client, msg.session, msg.version, msg.snapshot);
      } else {
        client.pending = true;
        this.engine.ensureSnapshot().catch(() => {});
      }
    }
  }

  /** Snapshot cache was filled via getSnapshot for the same session: pending clients only. */
  _onEngineSnapshot(res) {
    if (res?.snapshot == null || !res.session) return;
    for (const client of this.clients) {
      if (client.pending) this._sendSnapshot(client, res.session, res.version, res.snapshot);
    }
  }

  _onClientMessage(client, data) {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      wsSend(client.ws, { type: "error", error: "invalid JSON message" });
      return;
    }
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
      wsSend(client.ws, { type: "error", error: "message must be an object with a string type" });
      return;
    }
    switch (msg.type) {
      case "command": {
        const cmd = msg.cmd;
        if (!cmd || typeof cmd !== "object" || typeof cmd.type !== "string" || !cmd.type.trim()) {
          wsSend(client.ws, {
            type: "ack",
            cmdId: cmd?.cmdId ?? null,
            ok: false,
            error: "invalid command message: cmd.type (string) required",
          });
          return;
        }
        const params = {
          cmdId: typeof cmd.cmdId === "string" && cmd.cmdId ? cmd.cmdId : randomId("cmd"),
          type: cmd.type,
          payload: cmd.payload ?? {},
          // Server-side routing/UX events are delivered only to the origin
          // connection. Clients cannot spoof this because it is overwritten.
          origin: client.id,
        };
        if (cmd.baseVersion !== undefined) params.baseVersion = cmd.baseVersion;
        // Sent to the engine immediately (arrival order preserved over IPC).
        this.engine
          .request("command", params)
          .then((result) => {
            const ack = {
              type: "ack",
              cmdId: params.cmdId,
              ok: result?.ok !== false,
              version: result?.version ?? this.engine.version,
              session: result?.session ?? this.engine.session,
            };
            if (result?.result !== undefined) ack.result = result.result;
            if (result?.error) ack.error = result.error;
            if (!ack.ok && !ack.error) ack.error = "command failed";
            wsSend(client.ws, ack);
          })
          .catch((err) => {
            wsSend(client.ws, { type: "ack", cmdId: params.cmdId, ok: false, error: err.message });
          });
        break;
      }
      case "resync": {
        // A resync must produce the latest state; fetch it from the engine and
        // buffer live sync messages until that snapshot has been delivered.
        client.pending = true;
        client.buffer = [];
        this.engine.ensureSnapshot().catch(() => {});
        break;
      }
      case "ping":
        wsSend(client.ws, { type: "pong" });
        break;
      default:
        wsSend(client.ws, { type: "error", error: `unknown message type: ${msg.type}` });
    }
  }

  closeAll() {
    for (const client of [...this.clients]) {
      try {
        client.ws.close(1001, "server shutting down");
      } catch {
        /* ignore */
      }
    }
    this.clients.clear();
  }
}
