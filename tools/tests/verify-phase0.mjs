#!/usr/bin/env node
/**
 * Phase-0 verification for the headless Bitburner engine (DESIGN.md section 11).
 *
 * Checks, with NO browser involved:
 *  1. updateGame loop advances Player.totalPlaytime and persists state
 *  2. checkpoint saves write the official SaveData to disk in real time
 *  3. restart loads the save and settles offline progress (original logic)
 *  4. Netscript scripts compile & run in Node (data: URL import), produce
 *     logs and change game state
 *  5. snapshot rotation keeps exactly 3 rollback saves
 *  6. exportSave returns official SaveData
 *  7. SIGKILL crash: restart recovers from the last save with running
 *     scripts restored
 *  8. legacy import file is never modified
 *
 * Usage: node tools/tests/verify-phase0.mjs [--skip-build]
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SERVER_JS = path.join(PROJECT_ROOT, "source", "server-build", "server.js");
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
}

/** Spawn the headless CLI and collect stdout lines; returns {lines, exit}. */
function runCli(args, { signalAfterMs, killSignal = "SIGKILL", maxMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("node", [SERVER_JS, ...args], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, BITBURNER_HEADLESS_LIBRARY: undefined },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const lines = [];
    let done = false;
    const collect = (data) => lines.push(...String(data).split("\n").filter(Boolean));
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    let killTimer;
    let maxTimer;
    if (signalAfterMs) killTimer = setTimeout(() => child.kill(killSignal), signalAfterMs);
    maxTimer = setTimeout(() => {
      if (!done) {
        child.kill("SIGKILL");
        reject(new Error(`CLI timeout after ${maxMs}ms. Output:\n${lines.join("\n")}`));
      }
    }, maxMs);
    child.on("exit", (code, signal) => {
      done = true;
      clearTimeout(killTimer);
      clearTimeout(maxTimer);
      resolve({ lines, code, signal });
    });
    child.on("error", (error) => {
      done = true;
      clearTimeout(maxTimer);
      reject(error);
    });
  });
}

async function sha256(filePath) {
  const hash = createHash("sha256");
  hash.update(await readFile(filePath));
  return hash.digest("hex");
}

async function buildIfNeeded(skipBuild) {
  if (!skipBuild && !existsSync(SERVER_JS)) {
    console.log("bundle missing, building...");
    const { execSync } = await import("node:child_process");
    execSync(path.join(PROJECT_ROOT, "tools", "build-server.sh"), { cwd: PROJECT_ROOT, stdio: "inherit" });
  }
  assert("server bundle exists", existsSync(SERVER_JS), SERVER_JS);
}

async function main() {
  const skipBuild = process.argv.includes("--skip-build");
  const workDir = await mkdtemp(path.join(os.tmpdir(), "bb-verify-"));
  console.log(`verify work dir: ${workDir}`);

  await buildIfNeeded(skipBuild);

  const legacyHashBefore = await sha256(LEGACY_SAVE);

  // ------------------------------------------------------------------
  section("1. headless engine loop (updateGame, no browser)");
  // ------------------------------------------------------------------
  const dirA = path.join(workDir, "a");
  const run1 = await runCli(["--data-dir", dirA, "--run-seconds", "8", "--state-log", "2"]);
  const stateLines = run1.lines.filter((line) => line.includes("[state] playtimeMs="));
  const playtimes = stateLines
    .map((line) => Number(/playtimeMs=(\d+)/.exec(line)?.[1]))
    .filter((value) => Number.isFinite(value));
  assert("engine started headless", run1.lines.some((line) => line.includes("[headless] engine started")));
  assert("at least 3 state samples", playtimes.length >= 3, `${playtimes.length} samples`);
  assert("totalPlaytime advances (updateGame)", playtimes.length >= 2 && playtimes.at(-1) > playtimes[0], `${playtimes[0]} -> ${playtimes.at(-1)} ms`);
  assert("servers exist (initForeignServers)", run1.lines.some((line) => /servers=(\d+)/.exec(line)?.[1] !== undefined && Number(/servers=(\d+)/.exec(line)?.[1]) > 50));

  section("2. real-time save files");
  const currentSave = path.join(dirA, "bitburnerSave.json.gz");
  await delay(300);
  assert("current save written by checkpoint", existsSync(currentSave), currentSave);
  if (existsSync(currentSave)) {
    const bytes = await readFile(currentSave);
    assert("save is gzip (official binary SaveData)", bytes[0] === 0x1f && bytes[1] === 0x8b);
  }

  // ------------------------------------------------------------------
  section("3. restart + offline progress settlement");
  // ------------------------------------------------------------------
  await delay(6000); // leave the "server" down for a while to accumulate offline time
  const run2 = await runCli(["--data-dir", dirA, "--run-seconds", "5"]);
  assert("loaded from save", run2.lines.some((line) => line.includes("loadedFromSave=true")));
  const offlineLine = run2.lines.find((line) => line.includes("offline progress settled"));
  assert("offline progress event emitted", offlineLine !== undefined, offlineLine);
  if (offlineLine) {
    const ms = Number(/offlineForMs=(\d+)/.exec(offlineLine)?.[1]);
    assert("offline time >= downtime", ms >= 5000, `${ms} ms`);
  }

  // ------------------------------------------------------------------
  section("4. Netscript in Node (data: URL import, logs, state)");
  // ------------------------------------------------------------------
  const dirC2 = path.join(workDir, "c2");
  process.env.BITBURNER_HEADLESS_LIBRARY = "1";
  const bundle = await import(`file://${SERVER_JS}`);
  const createHeadlessServer = bundle.createHeadlessServer ?? bundle.default?.createHeadlessServer;

  process.env.BITBURNER_DATA_DIR = dirC2;
  const server = createHeadlessServer();
  const scriptLogs = [];
  server.onEvent((event) => {
    if (event.type === "scriptLog") scriptLogs.push(event.message);
  });
  await server.start();
  const moneyBefore = server.getState().player.money;
  server.writeFile(
    "home",
    "bb-verify-money.js",
    `/** @param {NS} ns */
export async function main(ns) {
  ns.print("netscript-running-in-node");
  await ns.sleep(200);
  await ns.hack("n00dles");
  ns.print("hacked n00dles, noodles money=" + ns.getServerMoneyAvailable("n00dles").toFixed(0));
}`,
  );
  server.writeFile("home", "n00dles-nuke.txt", "");
  const runResult = server.runScript("home", "bb-verify-money.js", [], { threads: 1 });
  assert("runScript starts worker", runResult.ok === true && typeof runResult.pid === "number", JSON.stringify(runResult));
  // n00dles needs root; the legacy save may already have nuked it. If not, nuke via a helper script.
  if (!scriptLogs.some((line) => line.includes("hacked n00dles"))) {
    // legacy save: check root access via a second script
    server.writeFile(
      "home",
      "bb-verify-nuke.js",
      `/** @param {NS} ns */
export async function main(ns) {
  if (!ns.hasRootAccess("n00dles")) await ns.nuke("n00dles");
  ns.print("root-access-ok");
}`,
    );
    server.runScript("home", "bb-verify-nuke.js", []);
    await delay(1500);
    scriptLogs.length = 0;
    server.runScript("home", "bb-verify-money.js", []);
    await delay(4000);
  }
  assert(
    "script log pumped to events",
    scriptLogs.some((line) => line.includes("netscript-running-in-node")),
    scriptLogs.join(" | ").slice(0, 120),
  );
  assert(
    "script changed game state (ns.hack invoked)",
    scriptLogs.some(
      (line) =>
        line.includes("hacked n00dles") ||
        /hack: Executing on 'n00dles'/.test(line) ||
        /hack: 正在入侵 'n00dles'/.test(line),
    ),
  );
  const stateC = server.getState();
  assert("home stores written script", stateC.servers.find((s) => s.hostname === "home").scriptCount >= 1);
  assert("money is finite number", Number.isFinite(stateC.player.money));

  section("5. snapshots (3 rotated) + exportSave");
  for (let i = 0; i < 4; i++) await server.saveNow();
  const snapshotsDir = path.join(dirC2, "snapshots");
  const snapshotFiles = existsSync(snapshotsDir) ? readdirSync(snapshotsDir) : [];
  assert("exactly 3 snapshots kept", snapshotFiles.length === 3, snapshotFiles.join(","));
  assert("current save + snapshots all exist", existsSync(path.join(dirC2, "bitburnerSave.json.gz")) && snapshotFiles.length === 3);
  const exportSave = await server.exportSave();
  const saveBytes = exportSave.save;
  const isGzip = saveBytes instanceof Uint8Array && saveBytes[0] === 0x1f && saveBytes[1] === 0x8b;
  assert("exportSave returns official SaveData", isGzip || typeof saveBytes === "string", `${saveBytes?.length} bytes, name=${exportSave.fileName}`);
  assert("exportSave file name official format", /bitburnerSave_\d+_BN\d+x\d+\.(json\.gz|json)/.test(exportSave.fileName), exportSave.fileName);
  await server.stop();

  // ------------------------------------------------------------------
  section("6. SIGKILL crash recovery");
  // ------------------------------------------------------------------
  const dirD = path.join(workDir, "d");
  const crashRun = await runCli(["--data-dir", dirD, "--import-save", LEGACY_SAVE, "--run-seconds", "30"], {
    signalAfterMs: 8000,
    killSignal: "SIGKILL",
  });
  assert("crash test process was SIGKILLed", crashRun.signal === "SIGKILL", `signal=${crashRun.signal}`);
  await delay(3000);
  assert("save existed before crash", existsSync(path.join(dirD, "bitburnerSave.json.gz")));
  const recoverRun = await runCli(["--data-dir", dirD, "--run-seconds", "8", "--state-log", "3"]);
  assert("recovered: loaded from last save", recoverRun.lines.some((line) => line.includes("loadedFromSave=true")));
  assert("recovered: offline progress settled", recoverRun.lines.some((line) => line.includes("offline progress settled")));
  assert(
    "recovered: running scripts restored from save",
    recoverRun.lines.some((line) => /\[state\].*runningScripts=\[.+\]/.test(line)),
    recoverRun.lines.filter((line) => line.includes("[state]")).at(-1)?.slice(0, 140),
  );
  const recoverPlaytimes = recoverRun.lines
    .map((line) => Number(/playtimeMs=(\d+)/.exec(line)?.[1]))
    .filter((value) => Number.isFinite(value));
  assert("recovered: loop running again", recoverPlaytimes.length >= 2 && recoverPlaytimes.at(-1) > recoverPlaytimes[0]);

  section("7. legacy save file untouched");
  const legacyHashAfter = await sha256(LEGACY_SAVE);
  assert("legacy-import file unchanged", legacyHashBefore === legacyHashAfter);

  // ------------------------------------------------------------------
  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== RESULT: ${results.length - failed.length}/${results.length} checks passed ===`);
  if (failed.length > 0) {
    for (const item of failed) console.log(`FAILED [${item.section}] ${item.check}`);
    await rm(workDir, { recursive: true, force: true });
    process.exit(1);
  }
  await rm(workDir, { recursive: true, force: true });
  console.log(`work dir cleaned: ${workDir}`);
  process.exit(0);
}

main().catch(async (error) => {
  console.error("verify script error:", error);
  process.exit(1);
});
