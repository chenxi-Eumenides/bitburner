#!/usr/bin/env node
// Joint phase-1 test: simulate two mirror clients against the live gateway.
// Verifies: snapshot on connect, WS command + ack, patch broadcast to both
// clients, sync HTTP command RPC with snapshot, terminal echo + clear.
import WebSocket from "../../source/node_modules/ws/index.js";

const GATEWAY = process.env.BITBURNER_GATEWAY ?? "http://127.0.0.1:8000";
const WS_URL = GATEWAY.replace(/^http/, "ws") + "/ws";
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && !ok ? ` (${detail})` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function connectClient(label) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const state = { label, ws, snapshots: [], patches: [], acks: [], events: [], session: null, version: 0 };
    ws.on("message", (data) => {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (msg.type === "snapshot") {
        state.snapshots.push(msg);
        state.session = msg.session;
        state.version = msg.version;
      } else if (msg.type === "patch") {
        state.patches.push(msg);
        state.version = msg.version;
        state.events.push(...(msg.events ?? []));
      } else if (msg.type === "ack") {
        state.acks.push(msg);
      }
    });
    ws.on("open", () => resolve(state));
    ws.on("error", reject);
  });
}

function sendCommand(client, type, payload) {
  const cmd = { cmdId: `test-${client.label}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type, payload, baseVersion: client.version };
  client.ws.send(JSON.stringify({ type: "command", cmd }));
  return cmd.cmdId;
}

// 1. Two clients connect and both receive full snapshots
const [a, b] = await Promise.all([connectClient("A"), connectClient("B")]);
await sleep(1500);
check("client A received snapshot", a.snapshots.length >= 1);
check("client B received snapshot", b.snapshots.length >= 1);
const snap = a.snapshots[0]?.snapshot;
check("snapshot has modules", !!snap?.modules && typeof snap.modules === "object");
check("snapshot has player", !!snap?.modules?.player);
check("snapshot has servers", !!snap?.modules?.servers);
check("snapshot has terminal DTO", !!snap?.terminal && Array.isArray(snap.terminal.output));
check("snapshot has tutorial", !!snap?.tutorial);
check("snapshot has activeScripts array", Array.isArray(snap?.activeScripts));
check("snapshot has meta", !!snap?.meta && typeof snap?.meta?.money === "number");
check("snapshot versions monotonic", a.snapshots[0]?.version >= 1);

// 2. Client A runs a terminal command; both clients must see the patch
const termLenBefore = snap.terminal.output.length;
const cmdId = sendCommand(a, "terminal.execute", { command: "ls" });
await sleep(2000);
const ack = a.acks.find((m) => m.cmdId === cmdId);
check("terminal.execute acked ok", !!ack && ack.ok === true, JSON.stringify(ack?.error));
const sawPatchA = a.patches.length > 0;
const sawPatchB = b.patches.length > 0;
check("client A received patch after command", sawPatchA);
check("client B received broadcast patch", sawPatchB);
const terminalGrew = (client) =>
  client.patches.some((p) => (p.patches ?? []).some((op) => Array.isArray(op.path) && op.path[0] === "terminal")) ||
  (client.snapshots.at(-1)?.snapshot?.terminal?.output?.length ?? 0) > termLenBefore;
check("terminal output changed on A", terminalGrew(a));
check("terminal output changed on B", terminalGrew(b));

// 3. Settings command via WS; both clients converge
const settingsCmdId = sendCommand(a, "settings.update", { key: "MaxLogCapacity", value: 77 });
await sleep(1500);
const settingsAck = a.acks.find((m) => m.cmdId === settingsCmdId);
check("settings.update acked ok", !!settingsAck && settingsAck.ok === true, JSON.stringify(settingsAck?.error));
const bGotSettings = b.patches.some((p) =>
  (p.patches ?? []).some((op) => Array.isArray(op.path) && op.path[0] === "modules" && op.path[2] === "MaxLogCapacity"),
);
check("client B received settings patch", bGotSettings);

// 4. Sync HTTP RPC with snapshot (mirrors rpcCommand)
const res = await fetch(`${GATEWAY}/api/command`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    cmdId: `http-${Date.now()}`,
    type: "file.write",
    payload: { hostname: "home", filename: "mirror-test.js", content: "// written by verify script\n" },
    sync: true,
  }),
});
const rpc = await res.json();
check("sync file.write ok", res.ok && rpc.ok === true, JSON.stringify(rpc.error));
check("sync rpc returned snapshot", !!rpc.snapshot?.modules);
const fileWritten = !!rpc.snapshot?.modules?.servers && JSON.stringify(rpc.snapshot.modules.servers).includes("mirror-test.js");
check("rpc snapshot contains written file", fileWritten);
await sleep(1000);
const bGotFile = b.patches.some((p) => JSON.stringify(p.patches ?? []).includes("mirror-test")) || JSON.stringify(b.snapshots.at(-1)?.snapshot?.modules?.servers ?? {}).includes("mirror-test.js");
check("client B synced the file write", bGotFile);

// 5. Unknown command type returns ok:false (no local execution semantics)
const unknown = await fetch(`${GATEWAY}/api/command`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ cmdId: `http-unknown-${Date.now()}`, type: "definitely.not.a.command", payload: {} }),
});
const unknownBody = await unknown.json();
check("unknown command returns ok:false", unknownBody.ok === false && typeof unknownBody.error === "string");

// 6. terminal.clear works
const clearCmdId = sendCommand(a, "terminal.clear", {});
await sleep(1500);
const clearAck = a.acks.find((m) => m.cmdId === clearCmdId);
check("terminal.clear acked ok", !!clearAck && clearAck.ok === true, JSON.stringify(clearAck?.error));

// 7. cleanup: delete the test file
const del = await fetch(`${GATEWAY}/api/command`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    cmdId: `http-del-${Date.now()}`,
    type: "file.delete",
    payload: { hostname: "home", filename: "mirror-test.js" },
    sync: true,
  }),
});
check("file.delete ok", del.ok && (await del.json()).ok === true);

a.ws.close();
b.ws.close();

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed > 0 ? 1 : 0);
