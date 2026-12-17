#!/usr/bin/env node
/**
 * Phase-1 engine host child process (PROTOCOL.md sections 1 and 3).
 *
 * Forked by the gateway (server/index.mjs) with Node IPC. Loads the headless
 * bundle (source/server-build/server.js) in library mode and bridges the
 * engine to the gateway:
 *
 *   gateway -> engine:  { kind: "request", id, method, params }
 *   engine -> gateway:  { kind: "ready" | "response" | "sync", ... }
 *
 * Data directory comes from BITBURNER_DATA_DIR (default: <project>/data/runtime).
 * The session id is regenerated on every start; clients must reset their
 * mirror when it changes.
 */
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(here, "../source/server-build/server.js");

// Must be set before the bundle is required (library mode skips the CLI main).
process.env.BITBURNER_HEADLESS_LIBRARY = "1";
if (!process.env.BITBURNER_DATA_DIR) {
  process.env.BITBURNER_DATA_DIR = path.resolve(here, "../data/runtime");
}

const require = createRequire(import.meta.url);

let bundle;
try {
  bundle = require(bundlePath);
} catch (error) {
  console.error(`[engine-host] failed to load bundle ${bundlePath}:`, error);
  process.exit(1);
}

const createEngineHost = bundle.createEngineHost ?? bundle.default?.createEngineHost;
if (typeof createEngineHost !== "function") {
  console.error(`[engine-host] bundle does not export createEngineHost: ${bundlePath}`);
  process.exit(1);
}

const session = `e-${Date.now()}-${randomBytes(4).toString("hex")}`;

const host = createEngineHost({
  session,
  send: (message) => {
    if (typeof process.send === "function") {
      try {
        process.send(message);
      } catch (error) {
        console.error("[engine-host] IPC send failed:", error);
      }
    } else {
      console.warn("[engine-host] no IPC channel; dropping message:", message?.kind);
    }
  },
});

process.on("message", (message) => {
  try {
    host.handleMessage(message);
  } catch (error) {
    console.error("[engine-host] message handling failed:", error);
  }
});

// Gateway died or closed the channel: do not linger.
process.on("disconnect", () => {
  console.log("[engine-host] IPC channel closed; exiting");
  process.exit(0);
});

const shutdown = (signal) => {
  const restarting = typeof host.isRestartPending === "function" && host.isRestartPending();
  // Restart barrier: after import/restore/reset succeeded, the old engine must
  // not run a final save that would overwrite the switched save / recreate a
  // reset save. host.stop()/Server.stop() also enforce the save gate.
  console.log(
    `[engine-host] received ${signal}; ${restarting ? "restart pending, skipping final save" : "saving and exiting"}`,
  );
  host
    .stop()
    .catch((error) => console.error("[engine-host] stop during shutdown failed:", error))
    .finally(() => process.exit(0));
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

process.on("uncaughtException", (error) => {
  console.error("[engine-host] uncaught exception:", error);
});
process.on("unhandledRejection", (reason) => {
  console.error("[engine-host] unhandled rejection:", reason);
});

host
  .start()
  .then(() => {
    console.log(`[engine-host] ready session=${session} dataDir=${process.env.BITBURNER_DATA_DIR}`);
  })
  .catch((error) => {
    console.error("[engine-host] fatal during start:", error);
    process.exit(1);
  });
