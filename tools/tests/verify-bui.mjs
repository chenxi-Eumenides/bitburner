#!/usr/bin/env node
/**
 * Browser UI (.bui) acceptance check using the local Chromium CDP helper.
 *
 * Requires a running server (default http://127.0.0.1:8000), e.g.:
 *   node tools/tests/verify-bui.mjs
 *
 * Covers:
 *  - terminal `run x.bui` opens an isolated browser UI panel
 *  - iframe sandbox/CSP isolation (no parent DOM, no fetch/network)
 *  - rns read, original unlock errors, run/exec/kill, port write/read
 *  - window minimize/expand/maximize/restore/close and script click events
 *  - server-side script started by rns is a real Netscript process
 */
import { launchPage, sleep } from "../lib/cdp.mjs";

const BASE = (process.env.BITBURNER_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const STAMP = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const BUI_FILE = `bui-self-${STAMP}.bui`;
const WORKER_FILE = `bui-self-${STAMP}-worker.js`;

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
async function command(type, payload = {}) {
  const res = await fetch(`${BASE}/api/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cmdId: `bui-self-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      payload,
    }),
  });
  return res.json();
}
async function status() {
  return (await (await fetch(`${BASE}/api/status`)).json())?.scripts ?? [];
}
const sleepUntil = async (fn, timeoutMs = 8000, interval = 100) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return true;
    await sleep(interval);
  }
  return false;
};
async function mouseClick(page, rect) {
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  await sleep(150);
}
async function terminalCommand(page, text) {
  await page.evaluate(`document.getElementById('terminal-input').focus()`);
  await page.send("Input.insertText", { text });
  for (const type of ["rawKeyDown", "keyUp"]) {
    await page.send("Input.dispatchKeyEvent", {
      type,
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    });
  }
}

const workerCode = `/** @param {NS} ns */
export async function main(ns) {
  ns.print("bui-worker-started");
  await ns.sleep(10000);
}
`;
const buiCode = `
document.body.style.cssText = "margin:0;padding:0;overflow:hidden;font-family:sans-serif";
const button = document.createElement("button");
button.textContent = "CLICK-ME";
button.style.cssText = "position:fixed;inset:0;width:100%;height:100%;font-size:20px;cursor:pointer";
button.addEventListener("click", () => rns.setTitle("BUI-CLICKED"));
document.body.appendChild(button);
rns.setTitle("BUI-LOADING");
(async () => {
  const flags = [];
  let isolated = false;
  try { void window.parent.document.body; } catch (_) { isolated = true; }
  flags.push(isolated ? "ISO" : "NOISO");
  let netBlocked = false;
  try { await fetch("/api/state"); } catch (_) { netBlocked = true; }
  flags.push(netBlocked ? "NETBLOCK" : "NETOK");
  try { await rns.stock.getForecast("SLRS"); flags.push("NOLOCK"); }
  catch (error) { flags.push(String(error.message).includes("4S 市场数据") ? "LOCK" : "BADLOCK"); }
  let pid = 0, pid2 = 0, killed = false, portOk = false, moneyOk = false;
  try {
    const p = await rns.getPlayer();
    moneyOk = typeof p.money === "number" && Math.round(p.money) >= 0;
    pid = await rns.run(${JSON.stringify(WORKER_FILE)}, 1);
    pid2 = await rns.exec(${JSON.stringify(WORKER_FILE)}, "home", 1);
    killed = await rns.kill(pid2);
    await rns.port.tryWrite(7, "hello");
    portOk = (await rns.port.read(7)) === "hello";
  } catch (error) {
    flags.push("ERR:" + error.message);
  }
  flags.push(pid > 0 ? "RUN" : "NORUN");
  flags.push(pid2 > 0 ? "EXEC" : "NOEXEC");
  flags.push(killed ? "KILL" : "NOKILL");
  flags.push(moneyOk ? "PLAYER" : "NOPLAYER");
  flags.push(portOk ? "PORT" : "NOPORT");
  rns.setTitle("BUI-" + flags.join("-"));
})();
`;

const R = await command("file.write", { hostname: "home", filename: WORKER_FILE, content: workerCode });
const B = await command("file.write", { hostname: "home", filename: BUI_FILE, content: buiCode });
if (!R.ok || !B.ok) {
  console.error("failed to create test files", R, B);
  process.exit(1);
}

const page = await launchPage({ url: `${BASE}/` });
try {
  await page.waitFor(`!!document.getElementById('terminal-input')`, { timeoutMs: 20000 });
  await sleep(400);

  await terminalCommand(page, `run ${BUI_FILE}`);
  const opened = await page
    .waitFor(`!!document.querySelector('iframe[sandbox="allow-scripts"]')`, { timeoutMs: 15000 })
    .then(() => true)
    .catch(() => false);
  check("terminal run *.bui opens sandboxed UI window", opened);

  const resultTitle = await page
    .waitFor(
      `(() => { const f = document.querySelector('iframe[sandbox="allow-scripts"]'); return f && f.title.startsWith('BUI-') && f.title !== 'BUI-LOADING' ? f.title : ''; })()`,
      { timeoutMs: 15000 },
    )
    .catch(() => "");
  const flags = resultTitle.split("-");
  check("rns.getPlayer works", flags.includes("PLAYER"), resultTitle);
  check("iframe cannot access parent DOM (opaque origin)", flags.includes("ISO"), resultTitle);
  check("iframe network is blocked by sandbox CSP", flags.includes("NETBLOCK"), resultTitle);
  check("rns unlock-gated API returns original 4S error", flags.includes("LOCK"), resultTitle);
  check("rns.run starts script on the .bui server", flags.includes("RUN"), resultTitle);
  check("rns.exec starts script on a specified server", flags.includes("EXEC"), resultTitle);
  check("rns.kill kills by pid with NS-compatible boolean result", flags.includes("KILL"), resultTitle);
  check("rns.port write/read communicate through a game port", flags.includes("PORT"), resultTitle);

  const started = await sleepUntil(async () => (await status()).some((s) => s.filename === WORKER_FILE), 5000);
  check("rns.run creates a real server-side Netscript process", started);

  // The whole iframe content is a clickable button: clicking it must reach the
  // user script and update the game window title through rns.setTitle.
  const frameRect = await page.evaluate(`document.querySelector('iframe[sandbox="allow-scripts"]').getBoundingClientRect().toJSON()`);
  await mouseClick(page, frameRect);
  const clicked = await sleepUntil(
    async () =>
      (await page.evaluate(`document.querySelector('iframe[sandbox="allow-scripts"]')?.title`)) === "BUI-CLICKED",
    5000,
  );
  check("UI script click events work inside the panel", clicked);

  // Window chrome controls.
  const buttonRect = async (title) =>
    page.evaluate(`(() => { const b = [...document.querySelectorAll('button[title]')].find((el) => el.title === ${JSON.stringify(title)}); return b ? b.getBoundingClientRect().toJSON() : null; })()`);
  const headerBtn = await buttonRect("最小化");
  check("window chrome exposes minimize/maximize/close controls", !!headerBtn && !!(await buttonRect("最大化")) && !!(await buttonRect("关闭")));
  await mouseClick(page, headerBtn);
  const minimized = await sleepUntil(
    async () => (await page.evaluate(`document.querySelector('iframe[sandbox="allow-scripts"]').getBoundingClientRect().height`)) === 0,
    3000,
  );
  check("minimize collapses the panel without closing the script", minimized);
  await mouseClick(page, await buttonRect("展开"));
  const restored = await sleepUntil(
    async () => (await page.evaluate(`document.querySelector('iframe[sandbox="allow-scripts"]').getBoundingClientRect().height`)) > 0,
    3000,
  );
  check("expand restores the panel", restored);
  const viewportWidth = await page.evaluate(`window.innerWidth`);
  await mouseClick(page, await buttonRect("最大化"));
  const maxed = await sleepUntil(
    async () => (await page.evaluate(`document.querySelector('iframe[sandbox="allow-scripts"]').getBoundingClientRect().width`)) >= viewportWidth - 40,
    3000,
  );
  check("maximize fills the viewport", maxed);
  await mouseClick(page, await buttonRect("还原"));
  const unmaxed = await sleepUntil(
    async () => (await page.evaluate(`document.querySelector('iframe[sandbox="allow-scripts"]').getBoundingClientRect().width`)) < viewportWidth - 40,
    3000,
  );
  check("restore returns to the previous window size", unmaxed);
  await mouseClick(page, await buttonRect("关闭"));
  const closed = await sleepUntil(
    async () => (await page.evaluate(`document.querySelectorAll('iframe[sandbox="allow-scripts"]').length`)) === 0,
    3000,
  );
  check("close removes the window and stops its script", closed);
} finally {
  await page.close?.();
  // Clean up server-side test artifacts.
  for (const s of await status()) {
    if (s.filename === WORKER_FILE) await command("script.kill", { pid: s.pid }).catch(() => {});
  }
  await sleep(100);
  await command("file.delete", { hostname: "home", filename: WORKER_FILE }).catch(() => {});
  await command("file.delete", { hostname: "home", filename: BUI_FILE }).catch(() => {});
}

console.log(`\n=== RESULT: ${passed}/${passed + failed} checks passed ===`);
if (failed > 0) process.exit(1);
