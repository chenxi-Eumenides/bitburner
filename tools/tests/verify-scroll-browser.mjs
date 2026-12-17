#!/usr/bin/env node
/**
 * Real-browser regression test for mirror-update scroll stability.
 *
 * The mirror patches its snapshot every engine tick, so GameRoot rerenders
 * while the user reads. This verifies:
 *  - Terminal keeps its scroll position after the user scrolls up, even while
 *    new output arrives, and follows new output again once back at the bottom.
 *  - Submitting a terminal command jumps back to the latest output.
 *  - Documentation keeps the reader's scroll position across mirror patches,
 *    scrolls to the top on internal navigation, and restores a saved position
 *    when switching tabs and back.
 *
 * Requires a running server (default http://127.0.0.1:8000), ideally an
 * isolated test instance because the terminal is cleared to build fixture
 * output:
 *   BITBURNER_URL=http://127.0.0.1:18296 node tools/tests/verify-scroll-browser.mjs
 */
import { launchPage, sleep } from "../lib/cdp.mjs";

const BASE = (process.env.BITBURNER_URL ?? "http://127.0.0.1:8000").replace(
  /\/$/,
  ""
);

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

async function command(type, payload = {}, sync = true) {
  const res = await fetch(`${BASE}/api/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cmdId: `scroll-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      payload,
      sync,
    }),
  });
  return res.json();
}

async function getVersion() {
  const state = await (await fetch(`${BASE}/api/state`)).json();
  return state?.snapshot?.version ?? -1;
}

async function sleepUntil(fn, timeoutMs = 6000, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(intervalMs);
  }
  return false;
}

const terminalInfo = (page) =>
  page.evaluate(`(() => {
    const el = document.getElementById('terminal');
    if (!el) return null;
    return {
      top: el.scrollTop,
      height: el.scrollHeight,
      client: el.clientHeight,
      bottom: el.scrollHeight - el.clientHeight,
      lines: el.children.length,
    };
  })()`);

async function terminalWheel(page, deltaY) {
  const point = await page.evaluate(`(() => {
    const r = document.getElementById('terminal').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await page.send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x: point.x,
    y: point.y,
    deltaX: 0,
    deltaY,
  });
}

async function submitTerminalCommand(page, text) {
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

const clickNav = (page, label) =>
  page.evaluate(`(() => {
    const li = [...document.querySelectorAll('li')].find((e) => e.innerText.trim() === ${JSON.stringify(
      label
    )});
    const el = li?.querySelector('[role=button]') || li;
    if (!el) return false;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return true;
  })()`);

// Fixture: a controlled terminal buffer long enough to overflow the viewport
// but still below MaxTerminalCapacity so appending grows scrollHeight.
const cleared = await command("terminal.clear", {});
if (!cleared.ok) {
  console.error(`Could not clear terminal fixture: ${JSON.stringify(cleared)}`);
  process.exit(1);
}
await sleep(400);
for (let i = 0; i < 3; i++) {
  const res = await command("terminal.execute", { command: "help" });
  if (!res.ok) {
    console.error(`Could not build terminal fixture: ${JSON.stringify(res)}`);
    process.exit(1);
  }
}
await sleep(600);

const page = await launchPage({ url: `${BASE}/` });
try {
  await page.waitFor(`!!document.getElementById('terminal-input')`, {
    timeoutMs: 20000,
  });
  await sleep(700);

  // 1. Initial load lands at the latest terminal output.
  const initial = await terminalInfo(page);
  check(
    "terminal starts scrolled to the bottom",
    initial &&
      initial.height > initial.client + 400 &&
      Math.abs(initial.top - initial.bottom) <= 2,
    JSON.stringify(initial)
  );

  // 2. Scrolling up persists even while new output arrives and mirror patches apply.
  await terminalWheel(page, -300);
  await sleepUntil(async () => {
    const info = await terminalInfo(page);
    return info.top < info.bottom - 100;
  }, 3000);
  const scrolledUp = await terminalInfo(page);
  const versionBeforeAppend = await getVersion();
  await command("terminal.execute", { command: "ls" });
  const grew = await sleepUntil(async () => {
    const info = await terminalInfo(page);
    return info.height > scrolledUp.height;
  }, 5000);
  await sleep(900);
  const afterAppend = await terminalInfo(page);
  const versionAfterAppend = await getVersion();
  check(
    "terminal scrolled up stays put when output/mirror updates arrive",
    grew &&
      versionAfterAppend > versionBeforeAppend &&
      Math.abs(afterAppend.top - scrolledUp.top) <= 1 &&
      afterAppend.top < afterAppend.bottom - 100,
    JSON.stringify({
      scrolledUp,
      afterAppend,
      versionBeforeAppend,
      versionAfterAppend,
    })
  );

  // 3. Submitting a command jumps to the latest output and resumes follow.
  await submitTerminalCommand(page, "ls");
  const jumpedToLatest = await sleepUntil(async () => {
    const info = await terminalInfo(page);
    return Math.abs(info.top - info.bottom) <= 2;
  }, 4000);
  const afterCommand = await terminalInfo(page);
  check(
    "submitting a terminal command jumps to latest output",
    jumpedToLatest && Math.abs(afterCommand.top - afterCommand.bottom) <= 2,
    JSON.stringify({ afterCommand })
  );

  // 4. Returning to the bottom via wheel resumes follow-output behavior.
  await terminalWheel(page, -300);
  await sleepUntil(async () => {
    const info = await terminalInfo(page);
    return info.top < info.bottom - 100;
  }, 3000);
  await terminalWheel(page, 99999);
  await sleepUntil(async () => {
    const info = await terminalInfo(page);
    return info.top >= info.bottom - 2;
  }, 3000);
  const backAtBottom = await terminalInfo(page);
  await command("terminal.execute", { command: "ls" });
  const grewAgain = await sleepUntil(async () => {
    const info = await terminalInfo(page);
    return info.height > backAtBottom.height && info.top >= info.bottom - 2;
  }, 5000);
  const afterFollow = await terminalInfo(page);
  check(
    "terminal follows new output after scrolling back to the bottom",
    grewAgain &&
      afterFollow.top > backAtBottom.top &&
      Math.abs(afterFollow.top - afterFollow.bottom) <= 2,
    JSON.stringify({ backAtBottom, afterFollow })
  );

  // 4. Documentation keeps the window scroll position across mirror patches.
  await clickNav(page, "文档");
  const docsLoaded = await page.waitFor(
    `[...document.querySelectorAll('button')].some((e) => e.innerText.trim() === '新手指南') && document.documentElement.scrollHeight > innerHeight + 500`,
    { timeoutMs: 8000 }
  );
  await sleep(500);
  await page.evaluate(`window.scrollTo(0, 600)`);
  await sleep(150);
  const docsScrolled = await page.evaluate(`window.scrollY`);
  const docsVersionBefore = await getVersion();
  await sleep(1100);
  const docsAfterWait = await page.evaluate(`window.scrollY`);
  const docsVersionAfter = await getVersion();
  check(
    "documentation scroll position persists across mirror patches",
    docsLoaded &&
      docsScrolled === 600 &&
      docsAfterWait === 600 &&
      docsVersionAfter > docsVersionBefore,
    JSON.stringify({
      docsLoaded,
      docsScrolled,
      docsAfterWait,
      docsVersionBefore,
      docsVersionAfter,
    })
  );

  // 5. Navigating to another documentation page scrolls to the top.
  const clickedDoc = await page.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((e) => e.innerText.trim() === '新手指南');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  const newDocLoaded = await sleepUntil(async () => {
    const h = await page.evaluate(`document.documentElement.scrollHeight`);
    return h > 5000;
  }, 6000);
  await sleep(350);
  const docNavScroll = await page.evaluate(`window.scrollY`);
  check(
    "documentation navigation opens the new page at the top",
    clickedDoc && newDocLoaded && docNavScroll === 0,
    JSON.stringify({ clickedDoc, newDocLoaded, docNavScroll })
  );

  // 6. Leaving and returning to Documentation restores the saved position.
  await page.evaluate(`window.scrollTo(0, 420)`);
  await sleep(150);
  const beforeLeave = await page.evaluate(`window.scrollY`);
  await clickNav(page, "终端");
  await page.waitFor(`!!document.getElementById('terminal-input')`, {
    timeoutMs: 8000,
  });
  await sleep(350);
  await clickNav(page, "文档");
  await sleepUntil(
    async () =>
      (await page.evaluate(`document.documentElement.scrollHeight`)) > 5000,
    6000
  );
  await sleep(400);
  const returned = await page.evaluate(`window.scrollY`);
  await sleep(900);
  const returnedAfterPatches = await page.evaluate(`window.scrollY`);
  check(
    "documentation restores saved scroll after switching tabs",
    beforeLeave === 420 && returned === 420 && returnedAfterPatches === 420,
    JSON.stringify({ beforeLeave, returned, returnedAfterPatches })
  );

  // 7. Theme Browser keeps the window scroll position across mirror patches.
  await clickNav(page, "设置");
  await page.waitFor(
    `[...document.querySelectorAll('button')].some((e) => e.innerText.trim() === '主题浏览器')`,
    { timeoutMs: 8000 }
  );
  const openedThemeBrowser = await page.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((e) => e.innerText.trim() === '主题浏览器');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  const themePageLoaded = await sleepUntil(async () => {
    return await page.evaluate(`(() =>
      [...document.querySelectorAll('button')].some((e) => e.innerText.trim() === '使用') &&
      document.documentElement.scrollHeight > innerHeight + 500
    )()`);
  }, 6000);
  await sleep(500);
  await page.evaluate(`window.scrollTo(0, 600)`);
  await sleep(150);
  const themeScrolled = await page.evaluate(`window.scrollY`);
  const themeVersionBefore = await getVersion();
  await sleep(1100);
  const themeAfterWait = await page.evaluate(`window.scrollY`);
  const themeVersionAfter = await getVersion();
  check(
    "theme browser scroll position persists across mirror patches",
    openedThemeBrowser &&
      themePageLoaded &&
      themeScrolled === 600 &&
      themeAfterWait === 600 &&
      themeVersionAfter > themeVersionBefore,
    JSON.stringify({
      openedThemeBrowser,
      themePageLoaded,
      themeScrolled,
      themeAfterWait,
      themeVersionBefore,
      themeVersionAfter,
    })
  );

  // 8. Opening/closing the theme screenshot preview restores the saved scroll.
  const zoomed = await page.evaluate(`(() => {
    const img = [...document.querySelectorAll('img')].find((e) => e.alt.endsWith('主题截图'));
    if (!img) return false;
    img.click();
    return true;
  })()`);
  await sleep(250);
  await page.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27,
  });
  await page.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27,
  });
  await sleep(600);
  const afterZoomClose = await page.evaluate(`window.scrollY`);
  check(
    "theme browser restores scroll after closing zoom preview",
    zoomed && afterZoomClose === 600,
    JSON.stringify({ zoomed, afterZoomClose })
  );
} finally {
  await page.close();
}

await command("terminal.clear", {}).catch(() => {});

console.log(`\nRESULT: ${passed}/${passed + failed} scroll checks passed`);
process.exit(failed === 0 ? 0 : 1);
