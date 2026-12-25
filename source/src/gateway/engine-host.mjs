#!/usr/bin/env node
/**
 * Phase-1 engine host child process (PROTOCOL.md sections 1 and 3).
 *
 * Forked by the gateway (source/src/gateway/index.mjs) with Node IPC. Loads the headless
 * bundle in library mode and bridges the engine to the gateway. Bundle lookup
 * order (first existing wins): BITBURNER_ENGINE_BUNDLE, <here>/../engine/server.js
 * (packaged layout), <here>/../../../dist/dev/engine/server.js (development layout):
 *
 *   gateway -> engine:  { kind: "request", id, method, params }
 *   engine -> gateway:  { kind: "ready" | "response" | "sync", ... }
 *
 * Data directory comes from BITBURNER_DATA_DIR (default: <root>/runtime).
 * The session id is regenerated on every start; clients must reset their
 * mirror when it changes.
 */
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const packagedRoot = path.resolve(here, ".."); // packaged: <release>
const devRoot = path.resolve(here, "..", "..", ".."); // dev: <repo>
const packagedBundlePath = path.resolve(packagedRoot, "engine", "server.js");
const devBundlePath = path.resolve(devRoot, "dist", "dev", "engine", "server.js");
const candidates = [
  process.env.BITBURNER_ENGINE_BUNDLE?.trim(),
  packagedBundlePath,
  devBundlePath,
].filter(Boolean);
const bundlePath = candidates.find((candidate) => existsSync(candidate));
if (!bundlePath) {
  console.error(
    `[engine-host] engine bundle not found; looked in:\n${candidates.map((c) => `  - ${c}`).join("\n")}`,
  );
  process.exit(1);
}
const isPackagedLayout =
  existsSync(path.join(packagedRoot, "server", "index.mjs")) &&
  existsSync(path.join(packagedRoot, "engine", "server.js"));

// Must be set before the bundle is required (library mode skips the CLI main).
process.env.BITBURNER_HEADLESS_LIBRARY = "1";
if (!process.env.BITBURNER_DATA_DIR) {
  process.env.BITBURNER_DATA_DIR = path.resolve(isPackagedLayout ? packagedRoot : devRoot, "runtime");
}

const require = createRequire(import.meta.url);

// Pure WASM SWC: no platform-specific native .node addon is needed, so the
// same release folder works on Windows/Linux/macOS. Initialize it before the
// engine bundle is loaded; the bundle's external `@swc/wasm-web` resolves to
// the same module instance and uses this initialized WASM state.
try {
  const swc = require("@swc/wasm-web");
  const swcPackageDir = path.dirname(require.resolve("@swc/wasm-web/package.json"));
  swc.initSync({ module: readFileSync(path.join(swcPackageDir, "wasm_bg.wasm")) });
} catch (error) {
  console.error("[engine-host] failed to initialize @swc/wasm-web:", error);
  process.exit(1);
}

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
