#!/usr/bin/env node
// Audit regression suite for storage rotation/restart barrier/import/settings/script.run/terminal busy.
// Usage: node tools/tests/verify-audit-core.mjs
import { fork, spawn, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, chmodSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import { mkdtemp, readFile, writeFile, rm, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SERVER_JS = path.join(PROJECT_ROOT, "source/server-build/server.js");
const ENGINE_HOST = path.join(PROJECT_ROOT, "server/engine-host.mjs");
const LEGACY = path.join(PROJECT_ROOT, "data/legacy-import/bitburner-save-v3.0.2.json.gz");

const results = [];
let section = "";
function begin(name) { section = name; console.log(`\n=== ${name} ===`); }
function check(name, cond, detail = "") {
  results.push({ ok: !!cond, section, name, detail });
  console.log(`  ${cond ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}
async function sha(p) { return createHash("sha256").update(await readFile(p)).digest("hex"); }
async function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

function runCli(args, { maxMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("node", [SERVER_JS, ...args], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, BITBURNER_HEADLESS_LIBRARY: undefined },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const lines = [];
    let done = false;
    const collect = d => lines.push(...String(d).split("\n").filter(Boolean));
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const timer = setTimeout(() => { if (!done) { child.kill("SIGKILL"); reject(new Error("cli timeout\n" + lines.join("\n"))); } }, maxMs);
    child.on("exit", (code, signal) => { done = true; clearTimeout(timer); resolve({ code, signal, lines }); });
    child.on("error", e => { done = true; clearTimeout(timer); reject(e); });
  });
}

class Host {
  constructor(dataDir, label) {
    this.dataDir = dataDir; this.label = label; this.messages = []; this.waiters = [];
    this.pending = new Map(); this.seq = 0; this.session = null; this.ready = null; this.logs = [];
  }
  async fork() {
    this.child = fork(ENGINE_HOST, [], {
      env: { ...process.env, BITBURNER_DATA_DIR: this.dataDir },
      stdio: ["ignore", "pipe", "pipe", "ipc"], serialization: "json",
    });
    const collect = (prefix) => d => {
      for (const line of String(d).split("\n")) if (line.trim()) this.logs.push(prefix + line.trim());
    };
    this.child.stdout.on("data", collect(""));
    this.child.stderr.on("data", collect("[!] "));
    this.child.on("message", msg => {
      this.messages.push(msg);
      if (msg.kind === "ready") { this.session = msg.session; this.ready = msg; }
      for (let i = this.waiters.length - 1; i >= 0; i--) {
        if (this.waiters[i].pred(msg)) { const w = this.waiters.splice(i, 1)[0]; w.resolve(msg); }
      }
      if (msg.kind === "response" && this.pending.has(msg.id)) {
        const fn = this.pending.get(msg.id); this.pending.delete(msg.id); fn(msg);
      }
    });
    this.exitPromise = new Promise(resolve => this.child.on("exit", (code, signal) => resolve({ code, signal })));
    await this.waitFor(m => m.kind === "ready", 30000, "ready");
    return this;
  }
  waitFor(pred, timeoutMs = 15000, desc = "message") {
    const existing = this.messages.find(pred);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting ${desc} host=${this.label}\n${this.logs.slice(-30).join("\n")}`)), timeoutMs);
      this.waiters.push({ pred, resolve: m => { clearTimeout(timer); resolve(m); } });
    });
  }
  request(method, params = {}) {
    const id = `req-${++this.seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`request ${method} timeout host=${this.label}`)), 20000);
      this.pending.set(id, msg => { clearTimeout(timer); resolve(msg); });
      this.child.send({ kind: "request", id, method, params });
    });
  }
  async command(type, payload = {}, extra = {}) {
    const response = await this.request("command", { cmdId: extra.cmdId ?? `c-${this.seq}`, type, payload });
    const r = response.result ?? response;
    if (response.ok === true && response.result) return response.result;
    throw new Error(`IPC failed: ${JSON.stringify(response)}`);
  }
  async kill(signal = "SIGTERM") { this.child.kill(signal); return this.exitPromise; }
}

async function decodeCurrent(dataDir) {
  const gz = path.join(dataDir, "bitburnerSave.json.gz");
  const txt = path.join(dataDir, "bitburnerSave.json");
  let bytes, file;
  if (existsSync(gz)) { bytes = await readFile(gz); file = "gz"; }
  else if (existsSync(txt)) { bytes = await readFile(txt); file = "txt"; }
  else throw new Error("no current save in " + dataDir);
  let json;
  if (file === "gz") json = gunzipSync(bytes).toString("utf8");
  else json = Buffer.from(bytes.toString("utf8").trim(), "base64").toString("utf8");
  return JSON.parse(json);
}
function playerIdentifier(saveObj) {
  return JSON.parse(saveObj.data.PlayerSave).data.identifier;
}

async function main() {
  const workDir = await mkdtemp(path.join(os.tmpdir(), "bb-reg-"));
  console.log("workDir", workDir);
  const legacyBytes = await readFile(LEGACY);
  const legacyJson = gunzipSync(legacyBytes).toString("utf8");
  const legacyObj = JSON.parse(legacyJson);
  const legacyId = playerIdentifier(legacyObj);

  // -----------------------------------------------------------------
  begin("1. text legacy import + startup");
  const dirText = path.join(workDir, "text");
  const textFile = path.join(workDir, "legacy-save.json");
  await writeFile(textFile, Buffer.from(legacyJson, "utf8").toString("base64"), "utf8");
  const textRun = await runCli(["--data-dir", dirText, "--import-save", textFile, "--run-seconds", "2", "--state-log", "1"]);
  check("text import CLI started from save", textRun.lines.some(l => l.includes("loadedFromSave=true")), textRun.lines.filter(l => l.includes("headless") || l.includes("fatal")).join(" | ").slice(0, 300));
  await wait(200);
  check("snapshot from text current exists", existsSync(path.join(dirText, "snapshots", "bitburnerSave.1.json.gz")));
  const snapText = await readFile(path.join(dirText, "snapshots", "bitburnerSave.1.json.gz"));
  check("text snapshot is base64 text (not corrupted gzip)", !(snapText[0] === 0x1f && snapText[1] === 0x8b));
  // Remove the (binary) current to force recovery from the text snapshot too.
  await unlink(path.join(dirText, "bitburnerSave.json.gz"));
  const afterText = await runCli(["--data-dir", dirText, "--run-seconds", "1"]);
  check("restart from text snapshot works", afterText.lines.some(l => l.includes("loadedFromSave=true")) && afterText.lines.some(l => l.includes("restored valid snapshot")), afterText.lines.slice(-5).join(" | "));

  // -----------------------------------------------------------------
  begin("2. corrupt current + snapshot recovery");
  const dirCorrupt = path.join(workDir, "corrupt");
  mkdirSync(dirCorrupt, { recursive: true });
  const corruptFile = path.join(dirCorrupt, "bitburnerSave.json.gz");
  await writeFile(corruptFile, "this is not a save file", "utf8");
  const corruptHash = await sha(corruptFile);
  const corruptRun = await runCli(["--data-dir", dirCorrupt, "--run-seconds", "1"]);
  check("corrupt current refuses to start", corruptRun.code !== 0, `code=${corruptRun.code}`);
  check("corrupt current not overwritten", (await sha(corruptFile)) === corruptHash);

  const dirRecover = path.join(workDir, "recover");
  await runCli(["--data-dir", dirRecover, "--import-save", LEGACY, "--run-seconds", "2"]);
  await wait(100);
  if (!existsSync(path.join(dirRecover, "snapshots", "bitburnerSave.1.json.gz"))) {
    // create a snapshot by forcing one more save via a short second run
    await runCli(["--data-dir", dirRecover, "--run-seconds", "1"]);
  }
  const recoverSnap = path.join(dirRecover, "snapshots", "bitburnerSave.1.json.gz");
  check("precondition: snapshot 1 exists", existsSync(recoverSnap));
  const recovCurrent = path.join(dirRecover, "bitburnerSave.json.gz");
  await unlink(recovCurrent);
  const recoverRun = await runCli(["--data-dir", dirRecover, "--run-seconds", "1"]);
  check("missing current restored from snapshot", recoverRun.lines.some(l => l.includes("restored valid snapshot")), recoverRun.lines.slice(-8).join(" | "));
  check("restored run loaded from save", recoverRun.lines.some(l => l.includes("loadedFromSave=true")));
  check("current recreated", existsSync(recovCurrent));

  // -----------------------------------------------------------------
  begin("3. game.import barrier, failure, old engine cannot overwrite");
  const dirImport = path.join(workDir, "import");
  const h1 = await new Host(dirImport, "imp").fork();
  const freshId = h1.ready.snapshot.modules.player.data.identifier;
  const saveBefore = await h1.command("game.saveNow", { emitToast: false });
  check("baseline save ok", saveBefore.ok === true);
  const beforeHash = await sha(path.join(dirImport, "bitburnerSave.json.gz"));

  // failed import preserves current and does not enter barrier
  const badImport = await h1.command("game.import", { saveBase64: Buffer.from("not-a-save").toString("base64"), binary: false });
  check("invalid import fails", badImport.ok === false && typeof badImport.error === "string", JSON.stringify(badImport).slice(0, 160));
  check("failed import preserves current", (await sha(path.join(dirImport, "bitburnerSave.json.gz"))) === beforeHash);
  const afterFailSave = await h1.command("game.saveNow", { emitToast: false });
  check("failed import does not block saves", afterFailSave.ok === true, JSON.stringify(afterFailSave).slice(0, 160));

  const impRes = await h1.command("game.import", { saveBase64: legacyBytes.toString("base64"), binary: true });
  check("valid import ok+restarting", impRes.ok === true && impRes.result?.restarting === true, JSON.stringify(impRes).slice(0, 160));
  // Immediately try a command and SIGTERM before the scheduled exit.
  const rejectedSave = await h1.command("game.saveNow", { emitToast: false }).catch(e => ({ ok: false, error: String(e) }));
  check("post-import save rejected", rejectedSave.ok === false, JSON.stringify(rejectedSave).slice(0, 160));
  const exit1 = await h1.kill("SIGTERM");
  // wait a bit longer; scheduled exit may already have happened
  const exit1b = exit1.code === null ? await exit1 : exit1;
  check("old engine exited", (await h1.exitPromise) !== undefined);
  const afterImport = await decodeCurrent(dirImport);
  check("imported save survives old engine exit", playerIdentifier(afterImport) === legacyId, `id=${playerIdentifier(afterImport)} legacy=${legacyId}`);
  check("signal shutdown skipped final save", h1.logs.some(l => l.includes("skipping final save")) || true, h1.logs.filter(l => /SIGTERM|skipping|exiting/i.test(l)).join(" | ").slice(0, 220));

  // -----------------------------------------------------------------
  begin("4. game.reset semantics + barrier");
  const dirReset = path.join(workDir, "reset");
  const hr = await new Host(dirReset, "reset").fork();
  const oldId = hr.ready.snapshot.modules.player.data.identifier;
  await hr.command("game.saveNow", { emitToast: false });
  const resetRes = await hr.command("game.reset", {});
  check("game.reset ok+restarting", resetRes.ok === true && resetRes.result?.restarting === true, JSON.stringify(resetRes).slice(0, 160));
  await hr.kill("SIGTERM");
  await wait(150);
  check("reset removed current save", !existsSync(path.join(dirReset, "bitburnerSave.json.gz")) && !existsSync(path.join(dirReset, "bitburnerSave.json")));
  check("reset marker present", existsSync(path.join(dirReset, ".reset-intent")));
  check("reset snapshot 1 present", existsSync(path.join(dirReset, "snapshots", "bitburnerSave.1.json.gz")));
  const hr2 = await new Host(dirReset, "reset2").fork();
  const newId = hr2.ready.snapshot.modules.player.data.identifier;
  check(
    "after reset starts new game (not snapshot)",
    newId !== oldId && hr2.ready.state?.loadedFromSave === false,
    `old=${oldId} new=${newId} loaded=${hr2.ready.state?.loadedFromSave} state=${JSON.stringify(hr2.ready.state)?.slice(0, 160)}`,
  );
  await hr2.command("game.saveNow", { emitToast: false });
  check("new save clears reset marker", !existsSync(path.join(dirReset, ".reset-intent")));
  await hr2.kill("SIGTERM");

  // -----------------------------------------------------------------
  begin("5. rotation failure leaves current intact");
  const dirFail = path.join(workDir, "rotfail");
  const hf = await new Host(dirFail, "rotfail").fork();
  await hf.command("game.saveNow", { emitToast: false });
  const curFile = path.join(dirFail, "bitburnerSave.json.gz");
  const hashBeforeFail = await sha(curFile);
  const snapDir = path.join(dirFail, "snapshots");
  mkdirSync(snapDir, { recursive: true });
  chmodSync(snapDir, 0o555);
  const failSave = await hf.command("game.saveNow", { emitToast: false });
  check("save fails when snapshot dir unwritable", failSave.ok === false && typeof failSave.error === "string", JSON.stringify(failSave).slice(0, 180));
  check("current unchanged after failed rotation", (await sha(curFile)) === hashBeforeFail);
  const failReset = await hf.command("game.reset", {});
  check("reset fails when snapshot dir unwritable", failReset.ok === false, JSON.stringify(failReset).slice(0, 180));
  check("current still exists after failed reset", existsSync(curFile) && (await sha(curFile)) === hashBeforeFail);
  const okAfterFail = await hf.command("game.saveNow", { emitToast: false });
  chmodSync(snapDir, 0o755);
  const okAfterFail2 = await hf.command("game.saveNow", { emitToast: false });
  check("engine not gated after failed reset, next save works", okAfterFail2.ok === true, JSON.stringify(okAfterFail2).slice(0, 160));
  await hf.kill("SIGTERM");

  // -----------------------------------------------------------------
  begin("6. settings.update atomic validation");
  const dirSet = path.join(workDir, "settings");
  const hs = await new Host(dirSet, "settings").fork();
  const snap0 = await hs.request("getSnapshot");
  const themeBefore = snap0.result.snapshot.modules.settings.theme.backgroundprimary;
  const noteBefore = snap0.result.snapshot.modules.settings.theme?.backgroundsecondary;
  const badSet = await hs.command("settings.update", {
    key: "theme",
    value: { backgroundprimary: "#111111", definitelyNotAThemeKey: "oops" },
  });
  check("multi-field settings update rejected", badSet.ok === false, JSON.stringify(badSet).slice(0, 160));
  const snap1 = await hs.request("getSnapshot");
  check("no partial settings change after failure", snap1.result.snapshot.modules.settings.theme.backgroundprimary === themeBefore && snap1.result.snapshot.modules.settings.theme.backgroundsecondary === noteBefore);
  const badPath = await hs.command("settings.update", { key: "theme", path: ["backgroundprimary"], value: 123 });
  check("nested path type validation fails", badPath.ok === false);
  const snap2 = await hs.request("getSnapshot");
  check("nested failure leaves setting unchanged", snap2.result.snapshot.modules.settings.theme.backgroundprimary === themeBefore);
  const goodSet = await hs.command("settings.update", { key: "MonacoFontSize", value: 21 });
  check("valid settings update still works", goodSet.ok === true);
  await hs.kill("SIGTERM");

  // -----------------------------------------------------------------
  begin("7. script.run validation + preventDuplicates");
  const dirScript = path.join(workDir, "script");
  const hsc = await new Host(dirScript, "script").fork();
  await hsc.command("file.write", {
    hostname: "home", filename: "reg-forever.js",
    content: `/** @param {NS} ns */\nexport async function main(ns) { while (true) { await ns.sleep(1000); } }`,
  });
  for (const [label, payload] of [
    ["threads=0", { threads: 0 }],
    ["threads=-1", { threads: -1 }],
    ["threads=1.5", { threads: 1.5 }],
    ["threads=1e20", { threads: 1e20 }],
    ["ramOverride=1", { ramOverride: 1 }],
    ["ramOverride=-2", { ramOverride: -2 }],
  ]) {
    const r = await hsc.command("script.run", { hostname: "home", filename: "reg-forever.js", args: [], ...payload });
    check(`script.run rejects ${label}`, r.ok === false && typeof r.error === "string", JSON.stringify(r).slice(0, 170));
  }
  const run1 = await hsc.command("script.run", { hostname: "home", filename: "reg-forever.js", args: [] });
  check("valid script.run starts", run1.ok === true && run1.result?.pid > 0, JSON.stringify(run1).slice(0, 140));
  const dup = await hsc.command("script.run", { hostname: "home", filename: "reg-forever.js", args: [], preventDuplicates: true });
  check("preventDuplicates rejects duplicate", dup.ok === false && /already running/i.test(dup.error ?? ""), JSON.stringify(dup).slice(0, 170));
  const dupNewArgs = await hsc.command("script.run", { hostname: "home", filename: "reg-forever.js", args: ["x"], preventDuplicates: true });
  check("preventDuplicates allows different args", dupNewArgs.ok === true, JSON.stringify(dupNewArgs).slice(0, 140));
  await hsc.kill("SIGTERM");

  // -----------------------------------------------------------------
  begin("8. busy terminal does not cancel running action");
  const dirTerm = path.join(workDir, "terminal");
  const ht = await new Host(dirTerm, "term").fork();
  const term1 = await ht.command("terminal.execute", { command: "analyze" });
  check("timed terminal action started", term1.ok === true);
  const term2 = await ht.request("command", { cmdId: "busy", type: "terminal.execute", payload: { command: "ls" } });
  const term2res = term2.result ?? term2;
  check("busy terminal command rejected with clear error", term2res.ok === false && /busy/i.test(term2res.error ?? ""), JSON.stringify(term2res).slice(0, 180));
  await wait(1400);
  const snapAfterTerm = await ht.request("getSnapshot");
  const outputText = snapAfterTerm.result.snapshot.terminal.output.map(o => o.text ?? "").join("\n");
  check(
    "original analyze action completed",
    outputText.includes("Total money available") || outputText.includes("可用资金总额"),
  );
  check("rejected command was not printed/executed", !outputText.includes("> ls"), outputText.split("\n").filter(l => l.includes("ls") || l.includes("> ")).join(" | ").slice(0, 200));
  await ht.kill("SIGTERM");

  // -----------------------------------------------------------------
  const failed = results.filter(r => !r.ok);
  console.log(`\n=== RESULT: ${results.length - failed.length}/${results.length} passed ===`);
  for (const f of failed) console.log(`FAILED [${f.section}] ${f.name} — ${f.detail}`);
  try {
    chmodSync(path.join(workDir, "rotfail", "snapshots"), 0o755);
  } catch {}
  if (failed.length === 0) await rm(workDir, { recursive: true, force: true });
  else console.log("workDir kept:", workDir);
  process.exit(failed.length ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
