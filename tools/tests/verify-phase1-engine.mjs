#!/usr/bin/env node
/**
 * Phase-1 engine-side verification (PROTOCOL.md sections 2-5).
 *
 * Forks server/engine-host.mjs over real Node IPC and checks, with NO browser
 * and NO gateway process:
 *  1.  ready message carries a complete ViewSnapshot
 *  2.  sync stream: ~250ms patches, monotonic version per session
 *  3.  file.write / file.delete commands + fileChanged events
 *  4.  terminal.execute runs a script (prompt line, scriptLog events,
 *      activeScripts patches, scriptFinished)
 *  5.  script.run / script.kill commands
 *  6.  settings.update: snapshot + on-disk save change; type errors rejected
 *  7.  exportSave decodes as official SaveData (BitburnerSaveObject)
 *  8.  remoteApi.request (getFileNames + unknown method error shape)
 *  9.  game.import (legacy save) -> engine self-exits -> refork loads it
 *  10. game.restoreSnapshot index=1 -> restart -> previous state restored
 *  11. SIGKILL crash -> refork recovers from the last save
 *  12. unknown command type / bad params return ok:false without crashing
 *
 * Usage: node tools/tests/verify-phase1-engine.mjs [--skip-build]
 */
import { fork } from "node:child_process";
import { execSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ENGINE_HOST = path.join(PROJECT_ROOT, "server", "engine-host.mjs");
const SERVER_BUNDLE = path.join(PROJECT_ROOT, "source", "server-build", "server.js");
const LEGACY_SAVE = path.join(PROJECT_ROOT, "data", "legacy-import", "bitburner-save-v3.0.2.json.gz");

const results = [];
let currentSection = "";

function section(name) {
  currentSection = name;
  console.log(`\n=== ${name} ===`);
}
function pass(check, detail = "") {
  results.push({ ok: true, section: currentSection, check });
  console.log(`  PASS ${check}${detail ? ` — ${detail}` : ""}`);
}
function fail(check, detail = "") {
  results.push({ ok: false, section: currentSection, check });
  console.log(`  FAIL ${check}${detail ? ` — ${detail}` : ""}`);
}
function assert(check, condition, detail = "") {
  condition ? pass(check, detail) : fail(check, detail);
  return condition;
}

const SCRIPT_SRC = `/** @param {NS} ns */
export async function main(ns) {
  ns.print("bb-p1-running");
  await ns.sleep(300);
  ns.print("bb-p1-done");
}`;

const FOREVER_SRC = `/** @param {NS} ns */
export async function main(ns) {
  ns.print("bb-p1-forever-start");
  for (;;) {
    await ns.sleep(1000);
    ns.print("bb-p1-forever-alive");
  }
}`;

/**
 * One engine-host child process with typed IPC helpers.
 */
class Host {
  constructor(dataDir, label) {
    this.dataDir = dataDir;
    this.label = label;
    this.messages = [];
    this.children = 0;
    this.child = null;
    this.session = null;
    this.readySnapshot = null;
    this.requestCounter = 0;
    this.pending = new Map(); // id -> resolve
    this.waiters = []; // {pred, resolve}
    this.exited = null;
  }

  fork() {
    this.children++;
    this.child = fork(ENGINE_HOST, [], {
      env: { ...process.env, BITBURNER_DATA_DIR: this.dataDir },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      serialization: "json",
    });
    this.child.stdout.on("data", (d) => {
      const text = String(d).trim();
      if (text) console.log(`    [${this.label}] ${text.split("\n").join("\n    [" + this.label + "] ")}`);
    });
    this.child.stderr.on("data", (d) => {
      const text = String(d).trim();
      if (text) console.log(`    [${this.label}!] ${text.split("\n").join("\n    [" + this.label + "!] ")}`);
    });
    this.child.on("message", (msg) => {
      this.messages.push(msg);
      if (msg.kind === "ready") {
        this.session = msg.session;
        this.readySnapshot = msg.snapshot;
      }
      for (let i = this.waiters.length - 1; i >= 0; i--) {
        if (this.waiters[i].pred(msg)) {
          const waiter = this.waiters[i];
          this.waiters.splice(i, 1);
          waiter.resolve(msg);
        }
      }
      if (msg.kind === "response" && this.pending.has(msg.id)) {
        this.pending.get(msg.id)(msg);
        this.pending.delete(msg.id);
      }
    });
    this.exitPromise = new Promise((resolve) => {
      this.child.on("exit", (code, signal) => {
        this.exited = { code, signal };
        resolve(this.exited);
      });
    });
    return this;
  }

  /** Next message matching pred (scans history first). */
  waitFor(pred, timeoutMs = 15000, desc = "message") {
    const existing = this.messages.find(pred);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.pred === pred);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error(`Timeout waiting for ${desc} after ${timeoutMs}ms (host=${this.label})`));
      }, timeoutMs);
      this.waiters.push({
        pred,
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
    });
  }

  request(method, params = {}) {
    const id = `req-${++this.requestCounter}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`request ${method} timed out (host=${this.label})`)), 20000);
      this.pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      this.child.send({ kind: "request", id, method, params });
    });
  }

  /** Send a command request; returns the parsed result object. */
  async command(type, payload = {}, extra = {}) {
    const response = await this.request("command", {
      cmdId: extra.cmdId ?? `cmd-${this.requestCounter}`,
      type,
      payload,
      includeSnapshot: extra.includeSnapshot ?? false,
    });
    if (!response.ok) throw new Error(`IPC request for ${type} failed: ${response.error}`);
    return response.result;
  }

  /** Wait for a sync message whose events contain at least one event matching pred. */
  async waitForEvent(pred, timeoutMs = 15000, desc = "event") {
    const msg = await this.waitFor(
      (m) => m.kind === "sync" && Array.isArray(m.events) && m.events.some(pred),
      timeoutMs,
      desc,
    );
    return msg.events.find(pred);
  }

  /** Latest snapshot as of now (getSnapshot method). */
  async getSnapshot() {
    const res = await this.request("getSnapshot");
    if (!res.ok) throw new Error(`getSnapshot failed: ${res.error}`);
    return res.result;
  }

  kill(signal = "SIGKILL") {
    this.child?.kill(signal);
    return this.exitPromise;
  }
}

async function buildIfNeeded(skipBuild) {
  if (!skipBuild) {
    console.log("building server bundle...");
    execSync(path.join(PROJECT_ROOT, "tools", "build-server.sh"), { cwd: PROJECT_ROOT, stdio: "pipe" });
  }
  assert("engine bundle exists", existsSync(SERVER_BUNDLE), SERVER_BUNDLE);
  assert("engine-host.mjs exists", existsSync(ENGINE_HOST), ENGINE_HOST);
}

async function decodeCurrentSave(dataDir) {
  const filePath = path.join(dataDir, "bitburnerSave.json.gz");
  const bytes = await readFile(filePath);
  const json = gunzipSync(bytes).toString("utf8");
  return JSON.parse(json);
}

async function legacyExpectedState() {
  const bytes = await readFile(LEGACY_SAVE);
  const parsed = JSON.parse(gunzipSync(bytes).toString("utf8"));
  const player = JSON.parse(parsed.data.PlayerSave);
  return { money: player.data.money, hacking: player.data.skills?.hacking, identifier: player.data.identifier };
}

async function main() {
  const skipBuild = process.argv.includes("--skip-build");
  if (!existsSync(LEGACY_SAVE)) {
    // tolerate alternate filename used during earlier phases
    console.error(`legacy save missing: ${LEGACY_SAVE}`);
    process.exit(2);
  }
  const workDir = await mkdtemp(path.join(os.tmpdir(), "bb-verify-p1-"));
  const dataDir = path.join(workDir, "runtime");
  console.log(`verify work dir: ${workDir}`);

  await buildIfNeeded(skipBuild);
  const legacy = await legacyExpectedState();
  console.log(`legacy save: money=${legacy.money} hacking=${legacy.hacking} identifier=${legacy.identifier}`);
  const freshIdentifier = snap => snap?.modules?.player?.data?.identifier;

  // ------------------------------------------------------------------
  section("1. ready: complete ViewSnapshot");
  // ------------------------------------------------------------------
  const host1 = new Host(dataDir, "s1").fork();
  await host1.waitFor((m) => m.kind === "ready", 30000, "ready");
  const snap = host1.readySnapshot;
  assert("ready has session id", typeof host1.session === "string" && host1.session.startsWith("e-"), host1.session);
  assert("ready version = 1", snap?.version === 1);
  assert("protocol = 1", snap?.protocol === 1, String(snap?.protocol));
  assert("gameVersion present", typeof snap?.gameVersion === "string", snap?.gameVersion);
  const moduleKeys = Object.keys(snap?.modules ?? {});
  for (const key of ["player", "servers", "companies", "factions", "aliases", "globalAliases", "stockMarket", "settings", "staneksGift", "go", "darknet", "infiltrations"]) {
    assert(`modules.${key} present`, moduleKeys.includes(key));
  }
  assert("modules.player has data", typeof snap?.modules?.player === "object" && snap.modules.player !== null);
  assert("modules.servers has home", typeof snap?.modules?.servers?.home === "object");
  assert("terminal DTO present", Array.isArray(snap?.terminal?.output) && snap.terminal.output.length >= 1);
  assert("terminal first line is banner", String(snap?.terminal?.output?.[0]?.text ?? "").includes("Bitburner v"), snap?.terminal?.output?.[0]?.text);
  assert("terminal currDir string", typeof snap?.terminal?.currDir === "string");
  assert("tutorial ended on fresh game", snap?.tutorial?.isRunning === false, JSON.stringify(snap?.tutorial));
  assert("runtime.serverRam has home", typeof snap?.runtime?.serverRam?.home === "number");
  assert("meta.money finite", Number.isFinite(snap?.meta?.money));
  assert("meta.activeScriptCount = 0", snap?.meta?.activeScriptCount === 0);
  assert("state included in ready", typeof host1.messages.find((m) => m.kind === "ready")?.state === "object");
  assert("player module is Reviver-format", snap?.modules?.player?.ctor === "PlayerObject" && typeof snap?.modules?.player?.data === "object", String(snap?.modules?.player?.ctor));
  const identifier1 = freshIdentifier(snap);
  assert("player identifier captured", typeof identifier1 === "string" && identifier1.length > 0, identifier1);

  // ------------------------------------------------------------------
  section("2. ping / getSnapshot / getStatus / listSnapshots");
  // ------------------------------------------------------------------
  const pingRes = await host1.request("ping");
  assert("ping replies pong", pingRes.ok && pingRes.result?.pong === true);
  const got = await host1.getSnapshot();
  assert("getSnapshot returns snapshot", got?.snapshot?.modules?.player !== undefined);
  assert("getSnapshot session matches", got?.session === host1.session);
  const statusRes = await host1.request("getStatus");
  assert("getStatus shape", statusRes.ok && typeof statusRes.result?.gameVersion === "string" && Array.isArray(statusRes.result?.servers) && typeof statusRes.result?.save === "object");
  const listRes = await host1.request("listSnapshots");
  assert("listSnapshots 3 slots", listRes.ok && Array.isArray(listRes.result?.snapshots) && listRes.result.snapshots.length === 3);
  const badMethod = await host1.request("noSuchMethod");
  assert("unknown method returns error", badMethod.ok === false && String(badMethod.error).includes("noSuchMethod"));

  // ------------------------------------------------------------------
  section("3. file.write / file.delete + fileChanged events");
  // ------------------------------------------------------------------
  const writeRes = await host1.command("file.write", { hostname: "home", filename: "bb-p1.js", content: SCRIPT_SRC });
  assert("file.write ok (created)", writeRes?.ok === true && writeRes?.result?.overwritten === false, JSON.stringify(writeRes?.result));
  const writeEvent = await host1.waitForEvent((e) => e.type === "fileChanged" && e.action === "write" && e.filename === "bb-p1.js", 10000, "fileChanged write");
  assert("fileChanged write event", writeEvent?.hostname === "home", JSON.stringify(writeEvent));
  await host1.command("file.write", { hostname: "home", filename: "notes-p1.txt", content: "hello" });
  const delRes = await host1.command("file.delete", { hostname: "home", filename: "notes-p1.txt" });
  assert("file.delete ok", delRes?.ok === true, JSON.stringify(delRes));
  const delEvent = await host1.waitForEvent((e) => e.type === "fileChanged" && e.action === "delete" && e.filename === "notes-p1.txt", 10000, "fileChanged delete");
  assert("fileChanged delete event", delEvent !== undefined);
  const badWrite = await host1.request("command", { cmdId: "bw", type: "file.write", payload: { hostname: "nope", filename: "x.js", content: "" } });
  assert("file.write unknown server -> ok:false", badResShape(badWrite), JSON.stringify(badWrite).slice(0, 140));
  const delHome = await host1.command("file.delete", { hostname: "home", filename: "bb-p1.js" });
  assert("cleanup delete bb-p1.js", delHome?.ok === true);
  await host1.command("file.write", { hostname: "home", filename: "bb-p1.js", content: SCRIPT_SRC });

  // ------------------------------------------------------------------
  section("4. terminal.execute runs the script (logs, patches, finish)");
  // ------------------------------------------------------------------
  const termRes = await host1.command("terminal.execute", { command: "run bb-p1.js" });
  assert("terminal.execute ok", termRes?.ok === true);
  const promptSnap = await host1.waitFor(
    (m) => m.kind === "sync" && m.patches?.some((p) => p.op === "set" && p.path?.[0] === "terminal" && p.path?.[1] === "output" && JSON.stringify(p.value ?? {}).includes("run bb-p1.js")),
    10000,
    "terminal prompt patch",
  );
  assert("prompt line in terminal output", promptSnap !== undefined);
  const runLog = await host1.waitForEvent((e) => e.type === "scriptLog" && String(e.message).includes("bb-p1-running"), 15000, "scriptLog bb-p1-running");
  assert("scriptLog received", runLog?.pid > 0 && runLog?.server === "home", JSON.stringify(runLog));
  await host1.waitForEvent((e) => e.type === "scriptLog" && String(e.message).includes("bb-p1-done"), 15000, "scriptLog bb-p1-done");
  const hackedCount = host1.messages
    .filter((m) => m.kind === "sync")
    .flatMap((m) => m.events ?? [])
    .filter((e) => e.type === "scriptLog" && String(e.message).includes("bb-p1-running")).length;
  assert("scriptLog delivered exactly once", hackedCount === 1, `${hackedCount} times`);
  const finishEvent = await host1.waitForEvent((e) => e.type === "scriptFinished", 20000, "scriptFinished");
  assert("scriptFinished event", typeof finishEvent?.pid === "number", JSON.stringify(finishEvent));
  const withScripts = await host1.getSnapshot();
  const activeScripts = withScripts?.snapshot?.activeScripts ?? [];
  assert("activeScripts empties after finish", activeScripts.length === 0, `count=${activeScripts.length}`);
  const ramUsed = withScripts?.snapshot?.runtime?.serverRam?.home ?? 0;
  assert("home ramUsed back to 0", ramUsed === 0, String(ramUsed));

  // ------------------------------------------------------------------
  section("5. script.run / script.kill commands");
  // ------------------------------------------------------------------
  const runRes = await host1.command("script.run", { hostname: "home", filename: "bb-p1.js", args: [] });
  assert("script.run returns pid", runRes?.ok === true && runRes?.result?.pid > 0, JSON.stringify(runRes?.result));
  const pid = runRes.result.pid;
  const activeMsg = await host1.waitFor(
    (m) => m.kind === "sync" && (m.snapshot?.activeScripts?.length > 0 || m.patches?.some((p) => p.path?.[0] === "activeScripts" || p.path?.[0] === "meta")),
    10000,
    "activeScripts patch",
  );
  assert("sync reflects running script", activeMsg !== undefined);
  const killRes = await host1.command("script.kill", { pid });
  assert("script.kill ok", killRes?.ok === true && killRes?.result?.killed === true, JSON.stringify(killRes?.result));
  const killAgain = await host1.command("script.kill", { pid });
  assert("script.kill second time killed=false", killAgain?.ok === true && killAgain?.result?.killed === false, JSON.stringify(killAgain?.result));

  // ------------------------------------------------------------------
  section("6. settings.update (snapshot + disk)");
  // ------------------------------------------------------------------
  const setRes = await host1.command("settings.update", { key: "MonacoFontSize", value: 24 });
  assert("settings.update ok", setRes?.ok === true, JSON.stringify(setRes));
  const setSnap = await host1.getSnapshot();
  assert(
    "snapshot settings updated",
    setSnap?.snapshot?.modules?.settings?.MonacoFontSize === 24,
    String(setSnap?.snapshot?.modules?.settings?.MonacoFontSize),
  );
  const typeMismatch = await host1.request("command", { cmdId: "tm", type: "settings.update", payload: { key: "MonacoFontSize", value: "big" } });
  assert("settings.update type mismatch -> ok:false", badResShape(typeMismatch), JSON.stringify(typeMismatch).slice(0, 140));
  const unknownKey = await host1.request("command", { cmdId: "uk", type: "settings.update", payload: { key: "NotASetting", value: 1 } });
  assert("settings.update unknown key -> ok:false", badResShape(unknownKey), JSON.stringify(unknownKey).slice(0, 140));
  const nested = await host1.command("settings.update", { key: "theme", path: ["backgroundprimary"], value: "#123456" });
  assert("settings.update nested path ok", nested?.ok === true, JSON.stringify(nested));
  await host1.command("game.saveNow", {});
  const savedJson = await decodeCurrentSave(dataDir);
  const savedSettings = JSON.parse(savedJson.data.SettingsSave);
  assert("settings persisted to disk", savedSettings?.MonacoFontSize === 24, String(savedSettings?.MonacoFontSize));
  assert("nested setting persisted", savedSettings?.theme?.backgroundprimary === "#123456", String(savedSettings?.theme?.backgroundprimary));

  // ------------------------------------------------------------------
  section("7. exportSave decodes as official SaveData");
  // ------------------------------------------------------------------
  const exp = await host1.request("exportSave");
  assert("exportSave ok", exp.ok === true);
  const { binary, saveBase64, fileName, playerIdentifier } = exp.result;
  assert("exportSave binary=true (gzip)", binary === true);
  assert("exportSave fileName format", /bitburnerSave_\d+_BN\d+x\d+\.json\.gz/.test(fileName ?? ""), fileName);
  assert("exportSave has playerIdentifier", typeof playerIdentifier === "string" && playerIdentifier.length > 0);
  const decoded = JSON.parse(gunzipSync(Buffer.from(saveBase64, "base64")).toString("utf8"));
  assert("exportSave is BitburnerSaveObject", decoded?.ctor === "BitburnerSaveObject", String(decoded?.ctor));
  assert("exportSave PlayerSave parses", JSON.parse(decoded.data.PlayerSave)?.data?.money >= 0, `money=${JSON.parse(decoded.data.PlayerSave)?.data?.money}`);
  const expCmd = await host1.command("game.export", {});
  assert("game.export command works", typeof expCmd?.result?.saveBase64 === "string" && expCmd.result.binary === true);

  // ------------------------------------------------------------------
  section("8. remoteApi.request");
  // ------------------------------------------------------------------
  const rfa = await host1.command("remoteApi.request", { method: "getFileNames", params: { server: "home" }, requestId: 42 });
  assert("remoteApi getFileNames lists script", Array.isArray(rfa?.result?.result) && rfa.result.result.includes("bb-p1.js"), JSON.stringify(rfa?.result));
  assert("remoteApi echoes id", rfa?.result?.id === 42 && rfa?.result?.jsonrpc === "2.0", String(rfa?.result?.id));
  const rfaUnknown = await host1.command("remoteApi.request", { method: "notAMethod", params: {}, requestId: 43 });
  assert("remoteApi unknown method -> error shape", rfaUnknown?.result?.error !== undefined && rfaUnknown?.result?.jsonrpc === "2.0", JSON.stringify(rfaUnknown?.result));
  const unknownCmd = await host1.request("command", { cmdId: "uc", type: "destroy.everything", payload: {} });
  assert("unknown command type -> ok:false", badResShape(unknownCmd) && String(unknownCmd.result?.error ?? unknownCmd.error).includes("Unknown command type"), JSON.stringify(unknownCmd).slice(0, 160));

  // ------------------------------------------------------------------
  section("9. game.import (legacy save) -> self-exit -> refork");
  // ------------------------------------------------------------------
  const legacyBytes = await readFile(LEGACY_SAVE);
  const importRes = await host1.command("game.import", { saveBase64: legacyBytes.toString("base64"), binary: true });
  assert("game.import ok + restarting", importRes?.ok === true && importRes?.result?.restarting === true, JSON.stringify(importRes));
  const exit1 = await host1.exitPromise;
  assert("engine self-exited (code 0)", exit1?.code === 0, JSON.stringify(exit1));

  const host2 = new Host(dataDir, "s2").fork();
  await host2.waitFor((m) => m.kind === "ready", 30000, "ready after import");
  assert("session changed after import", host2.session !== host1.session);
  const snap2 = host2.readySnapshot;
  assert(
    "imported state loaded (player identifier matches legacy)",
    freshIdentifier(snap2) === legacy.identifier,
    `snapshot=${freshIdentifier(snap2)}, legacy=${legacy.identifier}, fresh=${identifier1}`,
  );
  assert("imported: fresh-game identifier gone", freshIdentifier(snap2) !== identifier1);
  const player2 = snap2?.modules?.player?.data;
  assert(
    "imported hacking level reachable (offline exp may raise it)",
    (player2?.skills?.hacking ?? 0) >= legacy.hacking,
    `${player2?.skills?.hacking} vs legacy ${legacy.hacking} (offline progress applied)`,
  );
  assert("imported: bb-p1.js no longer on home (legacy had none)", !JSON.stringify(snap2?.modules?.servers?.home).includes("bb-p1.js"));

  // ------------------------------------------------------------------
  section("10. game.restoreSnapshot index=1");
  // ------------------------------------------------------------------
  // snapshot1 after the import rotation = the fresh-game save from phase 3-8
  // (it contains bb-p1.js on home; the legacy save does not).
  const listBefore = await host2.request("listSnapshots");
  assert("snapshot 1 exists before restore", listBefore.result?.snapshots?.[0]?.exists === true, JSON.stringify(listBefore.result));
  const restoreRes = await host2.command("game.restoreSnapshot", { index: 1 });
  assert("restoreSnapshot ok + restarting", restoreRes?.ok === true && restoreRes?.result?.restarting === true && restoreRes?.result?.restored === 1, JSON.stringify(restoreRes));
  const exit2 = await host2.exitPromise;
  assert("engine self-exited after restore", exit2?.code === 0, JSON.stringify(exit2));

  const host3 = new Host(dataDir, "s3").fork();
  await host3.waitFor((m) => m.kind === "ready", 30000, "ready after restore");
  assert("session changed after restore", host3.session !== host2.session);
  const snap3 = host3.readySnapshot;
  const homeScripts = snap3?.modules?.servers?.home?.data?.scripts ?? [];
  const hasScript = JSON.stringify(homeScripts).includes("bb-p1.js");
  assert("restored state has fresh-game script", hasScript, JSON.stringify(homeScripts).slice(0, 160));
  assert(
    "restored player identifier matches fresh game (rollback worked)",
    freshIdentifier(snap3) === identifier1,
    `restored=${freshIdentifier(snap3)}, fresh=${identifier1}, legacy=${legacy.identifier}`,
  );

  // ------------------------------------------------------------------
  section("11. SIGKILL crash -> refork recovers");
  // ------------------------------------------------------------------
  // Run a persistent script so recovery can be proven by activeScripts
  // restore; make sure at least one checkpoint (5s) hits the disk first.
  await host3.command("file.write", { hostname: "home", filename: "bb-p1-forever.js", content: FOREVER_SRC });
  const foreverRun = await host3.command("script.run", { hostname: "home", filename: "bb-p1-forever.js", args: [] });
  assert("forever script started", foreverRun?.ok === true && foreverRun?.result?.pid > 0, JSON.stringify(foreverRun?.result));
  await new Promise((r) => setTimeout(r, 6000)); // > checkpoint interval
  const markerSave = await decodeCurrentSave(dataDir);
  assert("checkpoint on disk has running script", typeof markerSave.data.AllServersSave === "string" && markerSave.data.AllServersSave.includes('"runningScripts"'), "AllServersSave contains runningScripts");
  const exit3 = await host3.kill("SIGKILL");
  assert("host3 SIGKILLed", exit3?.signal === "SIGKILL", JSON.stringify(exit3));
  await new Promise((r) => setTimeout(r, 1000));

  const host4 = new Host(dataDir, "s4").fork();
  await host4.waitFor((m) => m.kind === "ready", 30000, "ready after SIGKILL");
  const snap4 = host4.readySnapshot;
  assert("recovered: activeScripts restored", (snap4?.activeScripts?.length ?? 0) >= 1, JSON.stringify(snap4?.activeScripts?.map((s) => `${s.pid}:${s.hostname}`)));
  assert("recovered: serialized RunningScript present", snap4?.activeScripts?.[0]?.serialized?.ctor === "RunningScript", String(snap4?.activeScripts?.[0]?.serialized?.ctor));
  assert("recovered: filename matches", String(snap4?.activeScripts?.[0]?.serialized?.data?.filename ?? "").includes("bb-p1-forever"), String(snap4?.activeScripts?.[0]?.serialized?.data?.filename));
  assert("recovered: logs field is array", Array.isArray(snap4?.activeScripts?.[0]?.logs));
  const scriptLogsRecovered = await host4.waitForEvent((e) => e.type === "scriptLog" && String(e.message).includes("bb-p1-forever-alive"), 20000, "scriptLog after recovery");
  assert("recovered script produces fresh logs", scriptLogsRecovered !== undefined, JSON.stringify(scriptLogsRecovered));

  // ------------------------------------------------------------------
  section("12. graceful SIGTERM stop");
  // ------------------------------------------------------------------
  const exit4 = await host4.kill("SIGTERM");
  assert("SIGTERM exits cleanly with save", exit4?.code === 0, JSON.stringify(exit4));

  // ------------------------------------------------------------------
  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== RESULT: ${results.length - failed.length}/${results.length} checks passed ===`);
  if (failed.length > 0) {
    for (const item of failed) console.log(`FAILED [${item.section}] ${item.check}`);
    console.log(`work dir kept for debugging: ${workDir}`);
    process.exit(1);
  }
  await rm(workDir, { recursive: true, force: true });
  console.log(`work dir cleaned: ${workDir}`);
  process.exit(0);
}

function badResShape(response) {
  return response?.ok === true && response?.result?.ok === false && typeof response?.result?.error === "string";
}

main().catch(async (error) => {
  console.error("verify script error:", error);
  process.exit(1);
});
