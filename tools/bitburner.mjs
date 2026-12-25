#!/usr/bin/env node
/**
 * Cross-platform Bitburner gateway manager.
 *
 * Usage: node bitburner.mjs start|stop|restart|status
 *        bun bitburner.mjs start|stop|restart|status
 *
 * The same script works from the development checkout (tools/bitburner.mjs)
 * and from a packaged release directory (bitburner.mjs next to bitburner.sh /
 * bitburner.cmd, server/, engine/, web/).
 *
 * Layout is detected from this script's directory:
 * - packaged: <root>/server/index.mjs and <root>/engine/server.js exist
 * - development: repository root is the parent directory, gateway entry is
 *   source/src/gateway/index.mjs
 *
 * Runtime config is loaded through the gateway's own config module, so
 * runtime/config.json is generated on first use and environment overrides
 * (PORT, HOST, BITBURNER_DATA_DIR, BITBURNER_CONFIG, ...) behave the same as
 * the gateway itself.
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const PACKAGED =
  existsSync(path.join(scriptDir, "server", "index.mjs")) &&
  existsSync(path.join(scriptDir, "engine", "server.js"));
const ROOT = PACKAGED ? scriptDir : path.resolve(scriptDir, "..");
const ENTRY = PACKAGED
  ? path.join(ROOT, "server", "index.mjs")
  : path.join(ROOT, "source", "src", "gateway", "index.mjs");
const CONFIG_MODULE = PACKAGED
  ? path.join(ROOT, "server", "lib", "config.mjs")
  : path.join(ROOT, "source", "src", "gateway", "lib", "config.mjs");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadSettings() {
  if (!existsSync(CONFIG_MODULE)) {
    throw new Error(`config module not found: ${CONFIG_MODULE}`);
  }
  const mod = await import(pathToFileURL(CONFIG_MODULE).href);
  const config = mod.loadConfig(process.env);
  return {
    config,
    dataDir: config.dataDir,
    port: config.port,
    host: config.host,
  };
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function readPid(pidFile) {
  try {
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function tailLog(logFile, lines = 20) {
  try {
    const content = readFileSync(logFile, "utf8");
    return content.split(/\r?\n/).filter((line, index, all) => line !== "" || index < all.length - 1).slice(-lines).join("\n");
  } catch {
    return "";
  }
}

function ensureBuilds() {
  if (PACKAGED) {
    const required = [ENTRY, path.join(ROOT, "engine", "server.js"), path.join(ROOT, "web", "index.html")];
    const missing = required.filter((file) => !existsSync(file));
    if (missing.length > 0) {
      console.error(`[bitburner] ERROR: release package is incomplete; missing: ${missing.join(", ")}`);
      return false;
    }
    return true;
  }

  const enginePath = path.join(ROOT, "dist", "dev", "engine", "server.js");
  const webIndex = path.join(ROOT, "dist", "dev", "web-client", "index.html");
  if (!existsSync(enginePath)) {
    const buildScript = path.join(ROOT, "tools", "build-server.sh");
    if (process.platform !== "win32" && existsSync(buildScript)) {
      console.log("[bitburner] engine bundle missing (dist/dev/engine/server.js); building...");
      const result = spawnSync("bash", [buildScript], { cwd: ROOT, stdio: "inherit" });
      if (result.status !== 0) {
        console.warn("[bitburner] WARNING: build failed; gateway will keep retrying and serve 503");
      }
    } else {
      console.warn(
        `[bitburner] WARNING: engine bundle missing (${enginePath}); build it first (gateway will keep retrying and serve 503)`,
      );
    }
  }
  if (!existsSync(webIndex)) {
    console.log(
      "[bitburner] NOTE: dist/dev/web-client is not built yet; static pages will 503 until built (APIs unaffected)",
    );
  }
  return true;
}

async function start({ dataDir, port, host }) {
  const pidFile = path.join(dataDir, "bitburner-gateway.pid");
  const logFile = path.join(dataDir, "server.log");
  const existingPid = readPid(pidFile);
  if (existingPid && isAlive(existingPid)) {
    console.log(`[bitburner] already running (pid ${existingPid}, port ${port})`);
    return 0;
  }
  if (existingPid) {
    console.log(`[bitburner] removing stale pid file (pid ${existingPid} not alive)`);
    rmSync(pidFile, { force: true });
  }
  if (!ensureBuilds()) return 1;

  mkdirSync(dataDir, { recursive: true });
  console.log(`[bitburner] starting gateway on ${host}:${port} (data dir: ${dataDir})`);

  let child;
  let spawnError = null;
  const fd = openSync(logFile, "a");
  try {
    child = spawn(process.execPath, [ENTRY], {
      cwd: ROOT,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", fd, fd],
      env: { ...process.env, PORT: String(port), HOST: host, BITBURNER_DATA_DIR: dataDir },
    });
    child.on("error", (error) => {
      spawnError = error;
    });
    child.unref();
  } catch (error) {
    spawnError = error;
  } finally {
    closeSync(fd);
  }

  if (spawnError || !child?.pid) {
    console.error(`[bitburner] FAILED to start${spawnError ? `: ${spawnError.message}` : ""}; last log lines:`);
    const tail = tailLog(logFile, 20);
    if (tail) console.error(tail);
    return 1;
  }

  writeFileSync(pidFile, `${child.pid}\n`, "utf8");
  await sleep(1000);
  if (spawnError || !isAlive(child.pid)) {
    console.error(`[bitburner] FAILED to start${spawnError ? `: ${spawnError.message}` : ""}; last log lines:`);
    const tail = tailLog(logFile, 20);
    if (tail) console.error(tail);
    rmSync(pidFile, { force: true });
    return 1;
  }
  console.log(`[bitburner] started (pid ${child.pid}); logs: ${logFile} + ${path.join(dataDir, "engine.log")}`);
  return 0;
}

async function stop({ dataDir }) {
  const pidFile = path.join(dataDir, "bitburner-gateway.pid");
  const pid = readPid(pidFile);
  if (!pid || !isAlive(pid)) {
    console.log("[bitburner] not running");
    rmSync(pidFile, { force: true });
    return 0;
  }

  console.log(`[bitburner] stopping pid ${pid}...`);
  try {
    // On Windows Node ignores the signal name and terminates the process.
    process.kill(pid, process.platform === "win32" ? undefined : "SIGTERM");
  } catch (error) {
    if (error?.code !== "ESRCH") console.error(`[bitburner] stop signal failed: ${error?.message || error}`);
  }

  let waited = 0;
  while (isAlive(pid) && waited < 10_000) {
    await sleep(100);
    waited += 100;
  }
  if (isAlive(pid)) {
    console.log("[bitburner] did not exit in 10s; force terminating");
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* already gone */
    }
    await sleep(500);
  }
  rmSync(pidFile, { force: true });
  console.log("[bitburner] stopped");
  return 0;
}

async function status({ dataDir, port }) {
  const pidFile = path.join(dataDir, "bitburner-gateway.pid");
  const logFile = path.join(dataDir, "server.log");
  const pid = readPid(pidFile);
  if (pid && isAlive(pid)) {
    console.log(`[bitburner] running (pid ${pid}, port ${port}, data dir ${dataDir})`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/version`, {
        signal: AbortSignal.timeout(3000),
      });
      const text = await response.text();
      console.log(text.slice(0, 400));
    } catch {
      console.log("[bitburner] (HTTP /api/version not answering yet)");
    }
    return 0;
  }

  console.log("[bitburner] stopped");
  const tail = tailLog(logFile, 5);
  if (tail) {
    console.log("--- last log lines ---");
    console.log(tail);
  }
  return 1;
}

async function main() {
  const command = process.argv[2];
  if (!["start", "stop", "restart", "status"].includes(command)) {
    console.error("usage: bitburner start|stop|restart|status");
    return 2;
  }

  const settings = await loadSettings();
  switch (command) {
    case "start":
      return start(settings);
    case "stop":
      return stop(settings);
    case "restart":
      await stop(settings);
      return start(settings);
    case "status":
      return status(settings);
    default:
      return 2;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`[bitburner] ERROR: ${error?.message || error}`);
    process.exitCode = 1;
  });
