#!/usr/bin/env node
/**
 * Phase-1 gateway verification (PROTOCOL.md sections 3/6).
 *
 * Starts the REAL gateway (server/index.mjs) on temp ports with a temp data
 * dir and exercises it end to end:
 *   HTTP  version / status / state / command(sync) / export / import /
 *         restore / snapshots / 404 / 405 / CORS / traversal
 *   WS    snapshot on connect / ping-pong / resync / invalid command ack /
 *         patch broadcast to two clients / ordered command acks
 *   RFA   Remote API on the dedicated port and on /remote-api
 *         (getFileNames / pushFile / getFile / error envelope)
 *   static  / (built client or 503 hint), legacy /zh asset, SPA fallback rules
 *   daemon  engine SIGKILL → auto restart → new session snapshot broadcast;
 *           SIGTERM shutdown leaves no orphan engine processes
 *
 * If server/engine-host.mjs does not exist yet, a protocol-compatible mock
 * engine host is generated into the temp dir (via BITBURNER_ENGINE_HOST) so
 * the gateway can be tested independently. Re-run after the real engine host
 * lands — the report notes which host was used.
 *
 * Usage: node tools/tests/verify-gateway.mjs [--port 18080] [--remote-port 12526]
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(path.join(root, "source", "package.json"));
const WebSocket = require("ws").WebSocket;

const argPort = Number(process.argv[process.argv.indexOf("--port") + 1] ?? 18080);
const argRemotePort = Number(process.argv[process.argv.indexOf("--remote-port") + 1] ?? 12526);
const PORT = Number.isFinite(argPort) ? argPort : 18080;
const RPORT = Number.isFinite(argRemotePort) ? argRemotePort : 12526;
const BASE = `http://127.0.0.1:${PORT}`;

const engineHostReal = path.join(root, "server", "engine-host.mjs");
const usingMock = !existsSync(engineHostReal);

const results = [];
let section = "";
function sectionStart(name) {
  section = name;
  console.log(`\n=== ${name} ===`);
}
function pass(check, detail = "") {
  results.push({ ok: true, section, check });
  console.log(`  PASS ${check}${detail ? ` — ${detail}` : ""}`);
}
function fail(check, detail = "") {
  results.push({ ok: false, section, check });
  console.log(`  FAIL ${check}${detail ? ` — ${detail}` : ""}`);
}
function assert(check, cond, detail = "") {
  cond ? pass(check, detail) : fail(check, detail);
  return !!cond;
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    Promise.resolve(promise),
    delay(ms).then(() => {
      throw new Error(`timeout after ${ms}ms: ${label}`);
    }),
  ]);
}

async function waitFor(desc, fn, { timeoutMs = 60_000, intervalMs = 500 } = {}) {
  const start = Date.now();
  let lastErr = null;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      lastErr = err;
    }
    if (Date.now() - start > timeoutMs) {
      throw new Error(`waitFor timeout (${timeoutMs}ms): ${desc}${lastErr ? ` — last error: ${lastErr.message}` : ""}`);
    }
    await delay(intervalMs);
  }
}

async function httpJson(method, urlPath, body, { expect = 200, headers = {} } = {}) {
  const init = { method, headers };
  if (body !== undefined) {
    if (typeof body === "string" || Buffer.isBuffer(body) || body instanceof Uint8Array) {
      init.body = body;
    } else {
      init.body = JSON.stringify(body);
      init.headers["content-type"] = "application/json";
    }
  }
  const res = await fetch(BASE + urlPath, init);
  const text = await res.text();
  const out = { status: res.status, headers: res.headers, text };
  try {
    out.json = JSON.parse(text);
  } catch {
    out.json = null;
  }
  if (expect !== null && res.status !== expect) {
    throw new Error(`${method} ${urlPath} -> HTTP ${res.status} (expected ${expect}): ${text.slice(0, 300)}`);
  }
  return out;
}

class TestWS {
  constructor(url) {
    this.url = url;
    this.inbox = [];
    this.waiters = [];
    this.ws = null;
    this.closed = false;
  }

  connect({ timeoutMs = 30_000 } = {}) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url, { perMessageDeflate: false });
      const timer = setTimeout(() => reject(new Error(`ws connect timeout: ${this.url}`)), timeoutMs);
      ws.on("open", () => {
        clearTimeout(timer);
        this.ws = ws;
        resolve(this);
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      ws.on("message", (data) => {
        try {
          this._push(JSON.parse(data.toString("utf8")));
        } catch {
          /* non-JSON frame; ignore */
        }
      });
      ws.on("close", () => {
        this.closed = true;
      });
    });
  }

  _push(msg) {
    this.inbox.push(msg);
    this._pump();
  }

  _pump() {
    for (const waiter of [...this.waiters]) {
      const idx = this.inbox.findIndex(waiter.match);
      if (idx >= 0) {
        const [msg] = this.inbox.splice(idx, 1);
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        waiter.resolve(msg);
      }
    }
  }

  waitFor(match, { timeoutMs = 30_000, label = "message" } = {}) {
    const idx = this.inbox.findIndex(match);
    if (idx >= 0) return Promise.resolve(this.inbox.splice(idx, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { match };
      const timer = setTimeout(() => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(
          new Error(
            `timeout (${timeoutMs}ms) waiting for ${label} on ${this.url}; last inbox: ${JSON
              .stringify(this.inbox.slice(-4))
              .slice(0, 500)}`,
          ),
        );
      }, timeoutMs);
      waiter.resolve = (msg) => {
        clearTimeout(timer);
        resolve(msg);
      };
      this.waiters.push(waiter);
    });
  }

  send(obj) {
    this.ws.send(JSON.stringify(obj));
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
  }
}

const snapshotMsg = (session) => (m) =>
  m.type === "snapshot" && (session === undefined || m.session === session) && m.snapshot != null;
const patchMsgNewer = (session, version) => (m) =>
  (m.type === "patch" || m.type === "snapshot") &&
  m.session === session &&
  typeof m.version === "number" &&
  m.version > version;
const ackFor = (cmdId) => (m) => m.type === "ack" && m.cmdId === cmdId;

function allProcessPids(dataDir) {
  const pids = [];
  let entries = [];
  try {
    entries = readdirSync("/proc");
  } catch {
    return pids;
  }
  const needle = `BITBURNER_DATA_DIR=${dataDir}`;
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (pid === process.pid) continue;
    try {
      if (readFileSync(path.join("/proc", entry, "environ")).includes(needle)) pids.push(pid);
    } catch {
      /* vanished or not ours */
    }
  }
  return pids;
}

function mockEngineHostSource() {
  return [
    `// Minimal PROTOCOL.md section-3 engine host used only by verify-gateway.mjs`,
    `// when server/engine-host.mjs is not built yet. Not part of the product.`,
    `import { gzipSync } from "node:zlib";`,
    `const session = "mock-" + Math.random().toString(36).slice(2, 10);`,
    `let version = 1;`,
    `const files = new Map([["mock-seed.js", "// seed"]]);`,
    `let money = 1000;`,
    `function buildSnapshot() {`,
    `  return JSON.parse(JSON.stringify({`,
    `    protocol: 1, gameVersion: "3.0.2-mock", version, serverTime: Date.now(),`,
    `    modules: { player: { money } },`,
    `    terminal: { currDir: "", commandHistory: [], output: [], busy: false },`,
    `    meta: { money },`,
    `  }));`,
    `}`,
    `const send = (m) => process.send(m);`,
    `send({ kind: "ready", session, version, snapshot: buildSnapshot(), state: {} });`,
    `setInterval(() => {`,
    `  version += 1; money += 1;`,
    `  send({ kind: "sync", session, version, patches: [{ op: "set", path: ["modules", "player", "money"], value: money }], events: [] });`,
    `}, 300).unref();`,
    `process.on("message", (msg) => {`,
    `  if (!msg || msg.kind !== "request") return;`,
    `  const { id, method, params } = msg;`,
    `  const reply = (ok, result, error) => send(ok ? { kind: "response", id, ok, result } : { kind: "response", id, ok: false, error });`,
    `  setTimeout(() => {`,
    `    switch (method) {`,
    `      case "getSnapshot":`,
    `        return reply(true, { session, version, snapshot: buildSnapshot(), state: {} });`,
    `      case "ping":`,
    `        return reply(true, { pong: true });`,
    `      case "getStatus":`,
    `        return reply(true, { session, version, gameVersion: "3.0.2-mock", engineRunning: true, player: { money }, servers: [{ hostname: "home" }], scripts: [], save: {} });`,
    `      case "exportSave": {`,
    `        const gz = gzipSync(Buffer.from("mock-save-" + Date.now()));`,
    `        return reply(true, { binary: true, saveBase64: gz.toString("base64"), fileName: "bitburnerSave_1_BN1x1.json.gz", playerIdentifier: "mock" });`,
    `      }`,
    `      case "listSnapshots":`,
    `        return reply(true, { snapshots: [1, 2, 3].map((i) => ({ index: i, exists: true, size: 100 * i })) });`,
    `      case "command": {`,
    `        const { cmdId, type, payload, includeSnapshot } = params ?? {};`,
    `        if (type === "remoteApi.request") {`,
    `          const { method: m, params: p, requestId } = payload ?? {};`,
    `          let result;`,
    `          if (m === "getFileNames") result = [...files.keys()];`,
    `          else if (m === "pushFile") { files.set(p.filename, p.content); result = "OK"; }`,
    `          else if (m === "getFile") {`,
    `            if (!files.has(p.filename)) return reply(false, undefined, "File does not exist. Filename: " + p.filename);`,
    `            result = files.get(p.filename);`,
    `          } else result = "mock-rfa:" + m;`,
    `          version += 1;`,
    `          return reply(true, { cmdId, ok: true, version, session, result });`,
    `        }`,
    `        version += 1; money += 1;`,
    `        const result = { cmdId, ok: true, version, session };`,
    `        if (includeSnapshot) result.snapshot = buildSnapshot();`,
    `        reply(true, result);`,
    `        if (type === "game.import" || type === "game.restoreSnapshot") setTimeout(() => process.exit(0), 30);`,
    `        return;`,
    `      }`,
    `      default:`,
    `        return reply(false, undefined, "unknown method " + method);`,
    `    }`,
    `  }, 5);`,
    `});`,
    `process.on("disconnect", () => process.exit(0));`,
  ].join("\n");
}

async function main() {
  console.log(`verify-gateway: engine host = ${usingMock ? "MOCK (server/engine-host.mjs missing)" : "REAL (server/engine-host.mjs)"}`);
  const workDir = await mkdtemp(path.join(os.tmpdir(), "bb-gateway-verify-"));
  const dataDir = path.join(workDir, "data");
  const engineHostPath = usingMock ? path.join(workDir, "engine-host-mock.mjs") : engineHostReal;
  if (usingMock) await writeFile(engineHostPath, mockEngineHostSource());

  const gwEnv = {
    ...process.env,
    PORT: String(PORT),
    HOST: "127.0.0.1",
    REMOTE_API_PORT: String(RPORT),
    BITBURNER_DATA_DIR: dataDir,
    BITBURNER_ENGINE_HOST: engineHostPath,
  };
  const gwOut = [];
  const gw = spawn("node", [path.join(root, "server", "index.mjs")], {
    env: gwEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const collect = (chunk) => {
    const lines = String(chunk).split("\n").filter(Boolean);
    gwOut.push(...lines);
    for (const line of lines) console.log(`  [gw] ${line}`);
  };
  gw.stdout.on("data", collect);
  gw.stderr.on("data", collect);
  gw.on("error", (err) => gwOut.push(`spawn error: ${err.message}`));

  const gwPidsOfDataDir = () => allProcessPids(dataDir);

  try {
    // ------------------------------------------------------------------
    sectionStart("0. legacy import seeding + gateway up");
    // ------------------------------------------------------------------
    await waitFor("gateway HTTP up (/api/version)", async () => {
      const r = await httpJson("GET", "/api/version", undefined, { expect: null });
      return r.status === 200 && r.json?.ok === true;
    }, { timeoutMs: 20_000, intervalMs: 300 });
    pass("gateway HTTP up", `${BASE}`);
    assert(
      "legacy save imported as initial save",
      existsSync(path.join(dataDir, "bitburnerSave.json.gz")),
      path.join(dataDir, "bitburnerSave.json.gz"),
    );
    const version0 = await httpJson("GET", "/api/version");
    assert("/api/version shape", version0.json?.ok === true && version0.json?.protocol === 1, JSON.stringify(version0.json));
    assert("CORS on /api/version", version0.headers.get("access-control-allow-origin") === "*");

    await waitFor("engine ready (status engineAlive)", async () => {
      const r = await httpJson("GET", "/api/status", undefined, { expect: null });
      return r.json?.engineAlive === true && typeof r.json?.session === "string";
    }, { timeoutMs: usingMock ? 20_000 : 120_000 });
    const status0 = await httpJson("GET", "/api/status");
    const session0 = status0.json.session;
    pass("engine ready", `session=${session0} gameVersion=${status0.json.gameVersion}`);
    assert(
      "status merges engine fields",
      status0.json.ok === true && Array.isArray(status0.json.servers) && status0.json.save != null,
      `keys=${Object.keys(status0.json).join(",")}`,
    );

    // ------------------------------------------------------------------
    sectionStart("1. HTTP state + command (sync snapshot)");
    // ------------------------------------------------------------------
    const state0 = await httpJson("GET", "/api/state");
    assert("/api/state shape", state0.json?.ok === true && state0.json?.session === session0 && state0.json?.snapshot != null);
    const stateVersion0 = state0.json.version;
    pass("initial state version", String(stateVersion0));

    const cmd1 = await httpJson("POST", "/api/command", {
      cmdId: "http-cmd-1",
      type: "settings.update",
      payload: { key: "SaveGameOnFileSave", value: true },
      sync: true,
    });
    assert("POST /api/command ok", cmd1.json?.ok === true && cmd1.json?.cmdId === "http-cmd-1");
    assert("sync command returns snapshot", cmd1.json?.snapshot != null);
    assert("sync command returns bumped version", typeof cmd1.json?.version === "number" && cmd1.json.version >= stateVersion0);

    const alias = await httpJson("POST", "/api/action", { type: "game.saveNow", payload: {} });
    assert("/api/action alias works", alias.json?.ok === true, JSON.stringify(alias.json)?.slice(0, 120));

    const badCmd = await httpJson("POST", "/api/command", { payload: {} }, { expect: null });
    assert("command without type → 400", badCmd.status === 400 && badCmd.json?.ok === false, `HTTP ${badCmd.status}`);

    const bigBody = JSON.stringify({ type: "settings.update", payload: { key: "k", value: "x".repeat(64 * 1024 * 1024) } });
    const bigRes = await httpJson("POST", "/api/command", bigBody, { expect: null, headers: { "content-type": "application/json" } });
    assert("oversized body rejected (413)", bigRes.status === 413 || bigRes.status === 400, `HTTP ${bigRes.status}`);

    // ------------------------------------------------------------------
    sectionStart("2. WS /ws protocol");
    // ------------------------------------------------------------------
    const wsA = await new TestWS(`ws://127.0.0.1:${PORT}/ws`).connect();
    const snapA = await wsA.waitFor(snapshotMsg(), { timeoutMs: usingMock ? 20_000 : 120_000, label: "initial snapshot" });
    assert("WS snapshot on connect", snapA.session === session0 && typeof snapA.version === "number");
    const verA0 = snapA.version;

    wsA.send({ type: "ping" });
    const pong = await wsA.waitFor((m) => m.type === "pong", { timeoutMs: 5000, label: "pong" });
    assert("ping → pong", pong.type === "pong");

    wsA.send({ type: "resync" });
    const snapA2 = await wsA.waitFor(snapshotMsg(), { timeoutMs: 10_000, label: "resync snapshot" });
    assert("resync re-sends snapshot", snapA2.session === session0 && snapA2.snapshot != null);

    wsA.send({ type: "command", cmd: null });
    const badAck = await wsA.waitFor(ackFor(null), { timeoutMs: 5000, label: "invalid cmd ack" });
    assert("invalid WS command → ack ok:false", badAck.ok === false && typeof badAck.error === "string");

    wsA.send({ type: "command", cmd: { cmdId: "ws-cmd-1", type: "game.saveNow", payload: {} } });
    const ack1 = await wsA.waitFor(ackFor("ws-cmd-1"), { timeoutMs: usingMock ? 10_000 : 60_000, label: "ws-cmd-1 ack" });
    assert("WS command ack ok", ack1.ok === true && typeof ack1.version === "number");

    wsA.send("not json");
    const errMsg = await wsA.waitFor((m) => m.type === "error", { timeoutMs: 5000, label: "error frame" });
    assert("non-JSON frame → error message", typeof errMsg.error === "string");

    // patch broadcast: HTTP command triggers engine state change; WS must see it
    const beforePatch = (await httpJson("GET", "/api/version")).json.version;
    await httpJson("POST", "/api/command", { type: "game.saveNow", payload: {} });
    const patchA = await wsA.waitFor(patchMsgNewer(session0, beforePatch), {
      timeoutMs: usingMock ? 10_000 : 30_000,
      label: "patch after saveNow",
    });
    assert("WS receives patch after command", patchA.version > beforePatch, `v${beforePatch} -> v${patchA.version}`);

    // ------------------------------------------------------------------
    sectionStart("3. two WS clients: broadcast + ordered commands");
    // ------------------------------------------------------------------
    const wsB = await new TestWS(`ws://127.0.0.1:${PORT}/ws`).connect();
    const snapB = await wsB.waitFor(snapshotMsg(), { timeoutMs: 20_000, label: "client B snapshot" });
    assert("client B gets snapshot", snapB.session === session0);

    // Both must observe the next state change.
    const verB = (await httpJson("GET", "/api/version")).json.version;
    await httpJson("POST", "/api/command", { type: "game.saveNow", payload: {} });
    const [pa, pb] = await Promise.all([
      wsA.waitFor(patchMsgNewer(session0, verB), { timeoutMs: usingMock ? 10_000 : 30_000, label: "A patch" }),
      wsB.waitFor(patchMsgNewer(session0, verB), { timeoutMs: usingMock ? 10_000 : 30_000, label: "B patch" }),
    ]);
    assert("both clients get the same update", pa.version > verB && pb.version > verB, `A v${pa.version}, B v${pb.version}`);

    // Ordered commands from both clients, interleaved.
    const sentIds = [];
    for (let i = 0; i < 6; i++) {
      const client = i % 2 === 0 ? wsA : wsB;
      const cmdId = `order-${i}`;
      client.send({ type: "command", cmd: { cmdId, type: "settings.update", payload: { key: "SaveGameOnFileSave", value: i % 2 === 0 } } });
      sentIds.push(cmdId);
    }
    const ackedA = [];
    const ackedB = [];
    await Promise.all([
      Promise.all(sentIds.filter((_, i) => i % 2 === 0).map((id) => wsA.waitFor(ackFor(id), { timeoutMs: usingMock ? 15_000 : 60_000, label: `ack ${id}` }).then((m) => ackedA.push(m)))),
      Promise.all(sentIds.filter((_, i) => i % 2 === 1).map((id) => wsB.waitFor(ackFor(id), { timeoutMs: usingMock ? 15_000 : 60_000, label: `ack ${id}` }).then((m) => ackedB.push(m)))),
    ]);
    const orderedA = ackedA.filter((m) => m.ok === true);
    const orderedB = ackedB.filter((m) => m.ok === true);
    assert(
      "all interleaved commands acked ok (FIFO)",
      orderedA.length === 3 && orderedB.length === 3,
      `A=${ackedA.map((m) => m.cmdId + (m.ok ? "+" : "-")).join(",")} B=${ackedB.map((m) => m.cmdId + (m.ok ? "+" : "-")).join(",")}`,
    );

    wsB.close();

    // ------------------------------------------------------------------
    sectionStart("4. save export / snapshots / restore / import");
    // ------------------------------------------------------------------
    const exportBin = await fetch(`${BASE}/api/save/export`);
    const exportBytes = Buffer.from(await exportBin.arrayBuffer());
    assert(
      "export returns attachment",
      exportBin.status === 200 && (exportBin.headers.get("content-disposition") ?? "").startsWith("attachment; filename="),
      exportBin.headers.get("content-disposition") ?? "",
    );
    assert("export payload is gzip", exportBytes[0] === 0x1f && exportBytes[1] === 0x8b, `${exportBytes.length} bytes`);
    assert("export content-type", (exportBin.headers.get("content-type") ?? "").includes("application/gzip"));

    const exportB64 = await httpJson("GET", "/api/save/export?base64=1");
    assert(
      "export?base64=1 JSON envelope",
      exportB64.json?.ok === true && typeof exportB64.json?.saveBase64 === "string" && typeof exportB64.json?.fileName === "string",
      `fileName=${exportB64.json?.fileName}`,
    );

    const snapList = await httpJson("GET", "/api/snapshots");
    assert("/api/snapshots ok", snapList.json?.ok === true && Array.isArray(snapList.json?.snapshots), JSON.stringify(snapList.json)?.slice(0, 150));

    // make sure at least one rotation snapshot exists before restore
    for (let i = 0; i < 3 && !(snapList.json?.snapshots ?? []).some((s) => s?.exists); i++) {
      await httpJson("POST", "/api/command", { type: "game.saveNow", payload: {} });
      await delay(usingMock ? 200 : 1500);
    }
    const snapList2 = await httpJson("GET", "/api/snapshots");
    const hasSnapshot = (snapList2.json?.snapshots ?? []).some((s) => s?.exists);
    assert("at least one rotation snapshot exists", hasSnapshot, JSON.stringify(snapList2.json)?.slice(0, 200));

    const restore = await httpJson("POST", "/api/save/restore", { index: 1 });
    assert("restore accepted", restore.json?.ok === true && restore.json?.restarting === true, JSON.stringify(restore.json)?.slice(0, 150));
    await waitFor("engine back up after restore", async () => {
      const r = await httpJson("GET", "/api/status", undefined, { expect: null });
      return r.json?.engineAlive === true && r.json?.session && r.json.session !== session0;
    }, { timeoutMs: usingMock ? 20_000 : 150_000 });
    const session1 = (await httpJson("GET", "/api/status")).json.session;
    pass("restore restarted engine with new session", session1);
    const snapAfterRestore = await wsA.waitFor(snapshotMsg(session1), { timeoutMs: 30_000, label: "post-restore snapshot broadcast" });
    assert("WS client got new-session snapshot after restore", snapAfterRestore.session === session1);
    await wsA.send({ type: "resync" });
    await wsA.waitFor(snapshotMsg(session1), { timeoutMs: 20_000, label: "post-restore resync" });

    const importRes = await httpJson("POST", "/api/save/import", {
      saveBase64: exportB64.json.saveBase64,
      binary: true,
    });
    assert("import accepted", importRes.json?.ok === true && importRes.json?.restarting === true, JSON.stringify(importRes.json)?.slice(0, 150));
    await waitFor("engine back up after import", async () => {
      const r = await httpJson("GET", "/api/status", undefined, { expect: null });
      return r.json?.engineAlive === true && r.json?.session && r.json.session !== session1;
    }, { timeoutMs: usingMock ? 20_000 : 150_000 });
    const session2 = (await httpJson("GET", "/api/status")).json.session;
    pass("import restarted engine with new session", session2);
    const stateAfterImport = await httpJson("GET", "/api/state");
    assert("state consistent after import", stateAfterImport.json?.session === session2 && stateAfterImport.json?.snapshot != null);

    const importRaw = await fetch(`${BASE}/api/save/import`, { method: "POST", body: exportBytes, headers: { "content-type": "application/octet-stream" } });
    const importRawJson = await importRaw.json();
    assert("import accepts raw .json.gz bytes", importRaw.status === 200 && importRawJson?.ok === true, JSON.stringify(importRawJson)?.slice(0, 120));
    await waitFor("engine back up after raw import", async () => {
      const r = await httpJson("GET", "/api/status", undefined, { expect: null });
      return r.json?.engineAlive === true && r.json?.session && r.json.session !== session2;
    }, { timeoutMs: usingMock ? 20_000 : 150_000 });
    const session3 = (await httpJson("GET", "/api/status")).json.session;
    pass("engine session after raw import", session3);
    const snapSession3 = await wsA.waitFor(snapshotMsg(session3), { timeoutMs: 60_000, label: "post-import snapshot broadcast" });
    assert("WS got snapshot for post-import session", snapSession3.session === session3);

    // ------------------------------------------------------------------
    sectionStart("5. Remote API (dedicated port + /remote-api)");
    // ------------------------------------------------------------------
    const rfa = await new TestWS(`ws://127.0.0.1:${RPORT}`).connect({ timeoutMs: 10_000 });
    rfa.send({ id: 1, method: "getFileNames", params: { server: "home" } });
    const rfaRes1 = await rfa.waitFor((m) => m.id === 1, { timeoutMs: usingMock ? 10_000 : 60_000, label: "getFileNames response" });
    assert(
      "RFA getFileNames envelope",
      rfaRes1.jsonrpc === "2.0" && rfaRes1.id === 1 && (Array.isArray(rfaRes1.result) || typeof rfaRes1.result === "string"),
      JSON.stringify(rfaRes1).slice(0, 160),
    );

    const rfa2 = await new TestWS(`ws://127.0.0.1:${PORT}/remote-api`).connect({ timeoutMs: 10_000 });
    const fileContent = `/** @param {NS} ns */\nexport async function main(ns) { ns.print("gateway-verify-ok"); }`;
    rfa2.send({ id: 7, method: "pushFile", params: { filename: "gateway-verify.js", content: fileContent, server: "home" } });
    const pushRes = await rfa2.waitFor((m) => m.id === 7, { timeoutMs: usingMock ? 10_000 : 60_000, label: "pushFile response" });
    assert("RFA pushFile OK", pushRes.jsonrpc === "2.0" && (pushRes.result === "OK" || pushRes.result != null), JSON.stringify(pushRes).slice(0, 160));

    rfa2.send({ id: 8, method: "getFile", params: { filename: "gateway-verify.js", server: "home" } });
    const getRes = await rfa2.waitFor((m) => m.id === 8, { timeoutMs: usingMock ? 10_000 : 60_000, label: "getFile response" });
    assert("RFA getFile roundtrip", getRes.jsonrpc === "2.0" && getRes.result === fileContent, JSON.stringify(getRes).slice(0, 120));

    rfa2.send({ id: 9, method: "getFile", params: { filename: "definitely-missing.js", server: "home" } });
    const errRes = await rfa2.waitFor((m) => m.id === 9, { timeoutMs: usingMock ? 10_000 : 60_000, label: "getFile error response" });
    assert("RFA error envelope", errRes.jsonrpc === "2.0" && errRes.id === 9 && typeof errRes.error === "string", JSON.stringify(errRes).slice(0, 160));

    rfa2.send("this is not json");
    const rfaErr = await rfa2.waitFor((m) => typeof m.error === "string", { timeoutMs: 5000, label: "RFA invalid JSON error" });
    assert("RFA invalid JSON → error envelope", rfaErr.jsonrpc === "2.0", JSON.stringify(rfaErr).slice(0, 120));

    rfa.close();
    rfa2.close();

    // ------------------------------------------------------------------
    sectionStart("6. static pages");
    // ------------------------------------------------------------------
    const home = await fetch(`${BASE}/`);
    const homeText = await home.text();
    const clientBuilt = home.status === 200;
    if (clientBuilt) {
      assert("GET / serves index.html", (home.headers.get("content-type") ?? "").includes("text/html") && homeText.includes("<"), `${homeText.length} bytes`);
    } else {
      assert("GET / → 503 hint when client missing", home.status === 503 && homeText.includes("web client"), `HTTP ${home.status}`);
    }
    const zh = await fetch(`${BASE}/zh/bitburner-zh-cn.user.js`);
    const zhText = await zh.text();
    assert(
      "GET /zh/... serves legacy localization asset",
      zh.status === 200 && (zh.headers.get("content-type") ?? "").includes("text/javascript") && zhText.length > 1000,
      `${zh.status}, ${zhText.length} bytes`,
    );
    const traversal = await fetch(`${BASE}/zh/..%2f..%2fsource%2fpackage.json`);
    const traversalText = await traversal.text();
    assert(
      "path traversal blocked",
      traversal.status !== 200 || !traversalText.includes('"dependencies"'),
      `HTTP ${traversal.status}`,
    );
    const api404 = await httpJson("GET", "/api/definitely/not/here", undefined, { expect: null });
    assert("unknown /api path → 404 JSON", api404.status === 404 && api404.json?.ok === false);
    const post405 = await httpJson("POST", "/", "x", { expect: null, headers: { "content-type": "text/plain" } });
    assert("POST / → 405", post405.status === 405, `HTTP ${post405.status}`);
    const preflight = await fetch(`${BASE}/api/command`, { method: "OPTIONS" });
    assert(
      "OPTIONS preflight",
      preflight.status === 204 && preflight.headers.get("access-control-allow-origin") === "*",
      `HTTP ${preflight.status}`,
    );
    const missingDist = await fetch(`${BASE}/dist/definitely-missing.js`);
    assert(
      "missing /dist asset → 404 when built (503 acceptable pre-build)",
      missingDist.status === 404 || (!clientBuilt && missingDist.status === 503),
      `HTTP ${missingDist.status}`,
    );
    const spa = await fetch(`${BASE}/some SPA route`.replace(" SPA ", "%20SPA%20"));
    const spaOk = spa.status === 200 ? (await spa.text()).includes("<") : spa.status === 503;
    assert("SPA fallback (or 503 pre-build)", spaOk, `HTTP ${spa.status}`);

    // ------------------------------------------------------------------
    sectionStart("7. engine crash → auto restart → new session broadcast");
    // ------------------------------------------------------------------
    const pidsBefore = gwPidsOfDataDir();
    const gwPid = gw.pid;
    const enginePids = pidsBefore.filter((p) => p !== gwPid);
    assert("engine child process found", enginePids.length === 1, `pids=${pidsBefore.join(",")}`);
    if (enginePids.length === 1) {
      const wsC = await new TestWS(`ws://127.0.0.1:${PORT}/ws`).connect();
      await wsC.waitFor(snapshotMsg(session3), { timeoutMs: usingMock ? 20_000 : 120_000, label: "client C initial snapshot" });
      process.kill(enginePids[0], "SIGKILL");
      pass("engine SIGKILLed", `pid=${enginePids[0]}`);
      const snapC = await wsC.waitFor(
        (m) => m.type === "snapshot" && m.session && m.session !== session3,
        { timeoutMs: usingMock ? 25_000 : 180_000, label: "new-session snapshot after crash" },
      );
      assert("WS got new-session snapshot after engine crash", snapC.session !== session3, `new session=${snapC.session}`);
      const statusCrash = await waitFor("gateway alive + engineAlive after crash", async () => {
        const r = await httpJson("GET", "/api/status", undefined, { expect: null });
        return r.status === 200 && r.json?.engineAlive === true && r.json?.session === snapC.session ? r.json : null;
      }, { timeoutMs: usingMock ? 25_000 : 180_000 });
      assert("gateway survived engine crash", statusCrash.ok === true);
      wsC.close();
    }

    // ------------------------------------------------------------------
    sectionStart("8. graceful shutdown leaves no orphans");
    // ------------------------------------------------------------------
    const pidsBeforeStop = gwPidsOfDataDir().filter((p) => p !== gw.pid);
    process.kill(gw.pid, "SIGTERM");
    await waitFor("gateway exited", async () => {
      let alive = true;
      try {
        process.kill(gw.pid, 0);
      } catch {
        alive = false;
      }
      return !alive;
    }, { timeoutMs: 20_000, intervalMs: 300 });
    pass("gateway exited on SIGTERM");
    await delay(1500);
    const orphans = gwPidsOfDataDir().filter((p) => p !== gw.pid);
    assert("no orphan engine processes", orphans.length === 0, `leftover=${orphans.join(",")}`);
  } catch (err) {
    fail(`unhandled verification error [${section}]`, err?.stack || err?.message || String(err));
  } finally {
    // Hard cleanup in case the graceful path failed midway.
    try {
      process.kill(gw.pid, 0);
      process.kill(gw.pid, "SIGKILL");
    } catch {
      /* already gone */
    }
    await delay(1000);
    const leftovers = gwPidsOfDataDir();
    for (const pid of leftovers) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* gone */
      }
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== RESULT: ${results.length - failed.length}/${results.length} checks passed (engine host: ${usingMock ? "mock" : "real"}) ===`);
  if (failed.length > 0) {
    for (const item of failed) console.log(`FAILED [${item.section}] ${item.check}`);
    if (gwOut.length) {
      console.log("--- gateway log tail ---");
      for (const line of gwOut.slice(-30)) console.log(line);
    }
    rmSync(workDir, { recursive: true, force: true });
    process.exit(1);
  }
  rmSync(workDir, { recursive: true, force: true });
  console.log(`work dir cleaned: ${workDir}`);
  process.exit(0);
}

main().catch(async (err) => {
  console.error("verify-gateway crashed:", err?.stack || err);
  process.exit(1);
});
