#!/usr/bin/env node
/**
 * Real-browser acceptance check using the local Chromium CDP helper.
 *
 * Requires a running server (default http://127.0.0.1:8000), e.g.:
 *   tools/bitburner.sh start
 *   node tools/tests/verify-browser.mjs
 *
 * Covers:
 *  - original React UI loads in Chinese from the server mirror (no local engine)
 *  - terminal command on client A appears on client B (broadcast patches)
 *  - settings toggle on A syncs to server and client B; toggled back
 *  - `nano` navigation is local to the originating client
 *  - editor save on A auto-refreshes B's open Monaco model (no local overwrite)
 *  - screenshots saved to artifacts/
 */
import fs from "node:fs";
import path from "node:path";
import { launchPage, sleep } from "../lib/cdp.mjs";

const BASE = (process.env.BITBURNER_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const ROOT = path.resolve(import.meta.dirname, "..", "..");
const ARTIFACTS = process.env.BITBURNER_ARTIFACTS ?? path.join(ROOT, "artifacts");
const FILE = "e2e-sync-test.js";
const BASE_CODE = "/** @param {NS} ns */\nexport async function main(ns) {\n  ns.tprint('e2e');\n}\n";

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

async function command(type, payload = {}, sync = false) {
  const res = await fetch(`${BASE}/api/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cmdId: `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      payload,
      sync,
    }),
  });
  return res.json();
}
const getState = async () => (await (await fetch(`${BASE}/api/state`)).json()).snapshot;
const sleepUntil = async (fn, timeoutMs = 8000, interval = 150) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return true;
    await sleep(interval);
  }
  return false;
};
const settingValue = async () => (await getState()).modules.settings.SaveGameOnFileSave;
const clickNav = (page, label) =>
  page.evaluate(`(() => {
    const li = [...document.querySelectorAll('li')].find((e) => e.innerText.trim() === ${JSON.stringify(label)});
    const el = li?.querySelector('[role=button]') || li;
    if (!el) return false;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return true;
  })()`);
const checkboxState = (page) =>
  page.evaluate(`(() => {
    const el = [...document.querySelectorAll('input[type=checkbox]')].find((e) =>
      (e.closest('label')?.innerText || '').includes('保存文件时自动存档'));
    return el ? el.checked : null;
  })()`);
async function terminalCommand(page, text) {
  await page.evaluate(`document.getElementById('terminal-input').focus()`);
  await page.send("Input.insertText", { text });
  await page.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
  });
  await page.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
  });
}
async function clickEditor(page) {
  const rect = await page.evaluate(`(() => {
    const r = document.querySelector('.monaco-editor .view-lines').getBoundingClientRect();
    return { x: r.x, y: r.y };
  })()`);
  const x = rect.x + 60;
  const y = rect.y + 20;
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  await sleep(150);
}
const editorLines = (page) =>
  page.evaluate(
    `[...document.querySelectorAll('.monaco-editor .view-lines .view-line')].map(e => e.textContent.replace(/\\u00a0/g, ' '))`,
  );

fs.mkdirSync(ARTIFACTS, { recursive: true });
await command("file.write", { hostname: "home", filename: FILE, content: BASE_CODE });
await command("settings.update", { key: "SaveGameOnFileSave", value: true });
await sleep(300);

const A = await launchPage({ url: `${BASE}/` });
const B = await launchPage({ url: `${BASE}/` });
try {
  await Promise.all([
    A.waitFor(`!!document.getElementById('terminal-input')`, { timeoutMs: 20000 }),
    B.waitFor(`!!document.getElementById('terminal-input')`, { timeoutMs: 20000 }),
  ]);
  await sleep(500);
  check("two pages loaded original Chinese UI", (await A.evaluate(`document.body.innerText.includes('终端') && document.body.innerText.includes('黑客')`)) && (await B.evaluate(`document.body.innerText.includes('设置')`)));
  check(
    "native Chinese UI (no injected /zh userscript or overlay)",
    (await A.evaluate(`!document.querySelector('script[src*="/zh/"]') && !document.body.innerText.includes('显示：直接') && !document.body.innerText.includes('中文：开')`)) &&
      (await B.evaluate(`!document.querySelector('script[src*="/zh/"]') && !document.body.innerText.includes('显示：直接')`)),
  );

  // Terminal command on A syncs to B. `ls` prints the new file to terminal
  // output (unlike `cat`, which opens a dialog box in the original game).
  const marker = `// E2E_TERM_${Date.now()}`;
  await command("file.write", { hostname: "home", filename: FILE, content: `${marker}\n${BASE_CODE}` });
  await sleep(500);
  await terminalCommand(A, "ls");
  const termOk = await sleepUntil(async () => {
    const a = await A.evaluate(`document.getElementById('terminal')?.innerText || ''`);
    const b = await B.evaluate(`document.getElementById('terminal')?.innerText || ''`);
    return a.includes(FILE) && b.includes(FILE);
  }, 8000);
  check("terminal output on A broadcast to B", termOk);

  // Settings toggle on A syncs to B and back.
  await clickNav(A, "设置");
  await clickNav(B, "设置");
  await Promise.all([
    A.waitFor(`document.body.innerText.includes('自动存档间隔') && !!document.querySelector('input[type=checkbox]')`, { timeoutMs: 8000 }),
    B.waitFor(`document.body.innerText.includes('自动存档间隔') && !!document.querySelector('input[type=checkbox]')`, { timeoutMs: 8000 }),
  ]);
  check("settings checkbox starts true on both", (await checkboxState(A)) === true && (await checkboxState(B)) === true);
  await A.evaluate(`(() => {
    const el = [...document.querySelectorAll('input[type=checkbox]')].find((e) =>
      (e.closest('label')?.innerText || '').includes('保存文件时自动存档'));
    el.click();
  })()`);
  const offSynced = await sleepUntil(async () => (await settingValue()) === false && (await checkboxState(A)) === false && (await checkboxState(B)) === false);
  check("setting off on A syncs server and B UI", offSynced, JSON.stringify({ server: await settingValue(), a: await checkboxState(A), b: await checkboxState(B) }));
  await A.evaluate(`(() => {
    const el = [...document.querySelectorAll('input[type=checkbox]')].find((e) =>
      (e.closest('label')?.innerText || '').includes('保存文件时自动存档'));
    el.click();
  })()`);
  const onSynced = await sleepUntil(async () => (await settingValue()) === true && (await checkboxState(B)) === true);
  check("setting restored on A syncs to B", onSynced);
  await A.screenshot(path.join(ARTIFACTS, "verify-browser-settings-a.png"));
  await B.screenshot(path.join(ARTIFACTS, "verify-browser-settings-b.png"));

  // Return both to terminal, then `nano` on A must not navigate B.
  await clickNav(A, "终端");
  await clickNav(B, "终端");
  await Promise.all([
    A.waitFor(`!!document.getElementById('terminal-input')`, { timeoutMs: 6000 }),
    B.waitFor(`!!document.getElementById('terminal-input')`, { timeoutMs: 6000 }),
  ]);
  await terminalCommand(A, `nano ${FILE}`);
  await A.waitFor(`!!document.querySelector('.monaco-editor')`, { timeoutMs: 15000 });
  await sleep(600);
  check("nano on A opens editor only on A (route is local)", (await A.evaluate(`!!document.querySelector('.monaco-editor')`)) && (await B.evaluate(`!!document.getElementById('terminal-input')`)));

  // B opens the same file independently.
  await terminalCommand(B, `nano ${FILE}`);
  await B.waitFor(`!!document.querySelector('.monaco-editor')`, { timeoutMs: 15000 });
  await sleep(700);

  const editMarker = `// E2E_EDIT_${Date.now()}`;
  await clickEditor(A);
  await A.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Home", code: "Home", windowsVirtualKeyCode: 36, modifiers: 2 });
  await A.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Home", code: "Home", windowsVirtualKeyCode: 36, modifiers: 2 });
  await A.send("Input.insertText", { text: `${editMarker}\n` });
  await sleep(250);
  await A.evaluate(`(() => {
    const b = document.querySelector('button[aria-label^="Ctrl + S"]');
    if (!b) return false;
    b.click();
    return true;
  })()`);
  const savedServer = await sleepUntil(async () => JSON.stringify((await getState()).modules.servers).includes(editMarker), 8000);
  check("editor save on A persisted to server", savedServer);
  const bUpdated = await sleepUntil(async () => (await editorLines(B)).some((line) => line.includes(editMarker)), 8000);
  check("B editor auto-refreshed from A save", bUpdated, JSON.stringify(await editorLines(B)));
  await A.screenshot(path.join(ARTIFACTS, "verify-browser-editor-a.png"));
  await B.screenshot(path.join(ARTIFACTS, "verify-browser-editor-b.png"));
} finally {
  await A.close();
  await B.close();
  await command("file.delete", { hostname: "home", filename: FILE }).catch(() => {});
  await command("settings.update", { key: "SaveGameOnFileSave", value: true }).catch(() => {});
}

console.log(`\nRESULT: ${passed}/${passed + failed} browser checks passed`);
process.exit(failed === 0 ? 0 : 1);
