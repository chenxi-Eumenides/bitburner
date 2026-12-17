/**
 * Minimal Chrome DevTools Protocol helper for verification scripts.
 * Uses the locally cached Playwright Chromium headless shell and the project's
 * `ws` package (no new dependencies, no browser-control package required).
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const require = createRequire(path.join(ROOT, "source", "package.json"));
const WebSocket = require("ws");

export function resolveChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const home = process.env.HOME || "";
  const candidates = [
    path.join(home, ".cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell"),
    path.join(home, ".cache/ms-playwright/chromium-1208/chrome-linux64/chrome"),
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ];
  for (const candidate of candidates) {
    try {
      if (require("node:fs").existsSync(candidate)) return candidate;
    } catch {
      // ignore
    }
  }
  throw new Error("No Chromium binary found; set CHROME_BIN");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class BrowserPage {
  constructor(child, ws, debugPort, userDataDir) {
    this.child = child;
    this.ws = ws;
    this.port = debugPort;
    this.userDataDir = userDataDir;
    this.nextId = 0;
    this.pending = new Map();
    this.consoleLogs = [];
    this.exceptions = [];
    this.closed = false;

    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
        return;
      }
      if (msg.method === "Runtime.consoleAPICalled") {
        const type = msg.params.type;
        const text = (msg.params.args || [])
          .map((arg) => arg.value ?? arg.description ?? (arg.preview ? JSON.stringify(arg.preview) : ""))
          .join(" ");
        this.consoleLogs.push({ type, text });
      } else if (msg.method === "Runtime.exceptionThrown") {
        const d = msg.params.exceptionDetails;
        this.exceptions.push(d.exception?.description || d.text || "exception");
      }
    });
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error("BrowserPage is closed"));
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async init({ width = 1440, height = 1000 } = {}) {
    await this.send("Page.enable");
    await this.send("Runtime.enable");
    await this.send("Log.enable").catch(() => {});
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }

  async goto(url) {
    await this.send("Page.navigate", { url });
  }

  async evaluate(expression, { awaitPromise = true, returnByValue = true } = {}) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
      throw new Error(`evaluate failed: ${detail}`);
    }
    return result.result.value;
  }

  async waitFor(expression, { timeoutMs = 30000, intervalMs = 200, label = expression } = {}) {
    const start = Date.now();
    let lastError = null;
    let lastValue;
    while (Date.now() - start < timeoutMs) {
      try {
        lastValue = await this.evaluate(expression);
        if (lastValue) return lastValue;
      } catch (error) {
        lastError = error;
      }
      await sleep(intervalMs);
    }
    throw new Error(
      `Timed out waiting for ${label} after ${timeoutMs}ms (last=${JSON.stringify(lastValue)}, error=${lastError?.message})`,
    );
  }

  async screenshot(filePath) {
    const result = await this.send("Page.captureScreenshot", { format: "png" });
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, Buffer.from(result.data, "base64"));
    return filePath;
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      // ignore
    }
    try {
      this.child.kill("SIGKILL");
    } catch {
      // ignore
    }
  }
}

/**
 * Launch a Chromium page with a fresh profile.
 * @param {{ url?: string, debugPort?: number, userDataDir?: string, width?: number, height?: number, extraArgs?: string[] }} options
 */
export async function launchPage(options = {}) {
  const chrome = resolveChrome();
  const debugPort = options.debugPort ?? 20000 + Math.floor(Math.random() * 20000);
  const userDataDir = options.userDataDir ?? path.join(os.tmpdir(), `bb-cdp-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e5)}`);
  mkdirSync(userDataDir, { recursive: true });
  const args = [
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--hide-scrollbars",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    "--window-size=1440,1000",
    ...(options.extraArgs ?? []),
    "about:blank",
  ];
  const child = spawn(chrome, args, { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  let target = null;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json`);
      const targets = await response.json();
      target = targets.find((t) => t.type === "page") ?? targets[0];
      if (target?.webSocketDebuggerUrl) break;
    } catch {
      // not ready yet
    }
    if (child.exitCode !== null) throw new Error(`Chromium exited early: ${stderr.slice(-500)}`);
    await sleep(150);
  }
  if (!target) {
    try {
      child.kill("SIGKILL");
    } catch {
      // ignore
    }
    throw new Error(`Timed out waiting for Chromium DevTools endpoint: ${stderr.slice(-500)}`);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  const page = new BrowserPage(child, ws, debugPort, userDataDir);
  await page.init({ width: options.width ?? 1440, height: options.height ?? 1000 });
  if (options.url) await page.goto(options.url);
  return page;
}

export { sleep };
