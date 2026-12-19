#!/usr/bin/env node
/**
 * Bitburner gateway/daemon entry (PROTOCOL.md section 1).
 *
 * - Loads config from env (PORT/HOST/BITBURNER_DATA_DIR/REMOTE_API_PORT/...).
 * - Seeds the initial save from the configured legacy save on first boot.
 * - Starts the HTTP/WS gateway, then forks the engine (auto-restart w/ backoff).
 * - SIGINT/SIGTERM: close the port first, then stop the engine (SIGTERM,
 *   SIGKILL fallback) so no orphans remain.
 */
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "./lib/config.mjs";
import { createLogger } from "./lib/util.mjs";
import { EngineManager, ensureInitialSave } from "./lib/engine-manager.mjs";
import { Gateway } from "./gateway.mjs";

const config = loadConfig(process.env);
const log = createLogger("gateway");
if (config.configCreated) log.info(`generated default config file: ${config.configPath}`);
log.info(`config: ${config.configPath} (port=${config.port}, host=${config.host}, fileServer=${config.fileServerEnabled ? "on" : "off"})`);

// Capture first-boot status BEFORE creating the data dir, so the legacy
// import check (ensureInitialSave) can tell "fresh install" from "restart".
const dataDirExisted = existsSync(config.dataDir);
mkdirSync(config.dataDir, { recursive: true });

const engine = new EngineManager({
  engineHostPath: config.engineHostPath,
  dataDir: config.dataDir,
  logFile: path.join(config.dataDir, "engine.log"),
  log,
});
const gateway = new Gateway({ config, engine, log });

await gateway.start();
ensureInitialSave(config, dataDirExisted, log);
engine.start();

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  log.info(`${signal} received; shutting down (stop serving, then stop engine)...`);
  const forceTimer = setTimeout(() => {
    log.warn("shutdown did not finish in 10s; forcing exit");
    process.exit(1);
  }, 10_000);
  try {
    await gateway.shutdown();
    await engine.stop({ timeoutMs: 5000 });
  } catch (err) {
    log.error(`error during shutdown: ${err?.stack || err}`);
  }
  clearTimeout(forceTimer);
  log.info("bye");
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

// Engine/gateway glitches must not take the whole daemon down.
process.on("uncaughtException", (err) => {
  log.error(`uncaught exception (gateway stays alive): ${err?.stack || err}`);
});
process.on("unhandledRejection", (reason) => {
  log.error(`unhandled rejection (gateway stays alive): ${reason?.stack || reason}`);
});

log.info(
  `bitburner gateway up: http://${config.host}:${config.port} dataDir=${config.dataDir} ` +
    `remoteApiPort=${config.remoteApiPort} engineHost=${config.engineHostPath}`,
);
if (!existsSync(path.join(config.webClientDir, "index.html"))) {
  log.info("build/web-client/index.html not found yet; static pages will return 503 until the client is built");
}
