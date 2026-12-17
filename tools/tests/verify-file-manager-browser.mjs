#!/usr/bin/env node
/**
 * Real-browser acceptance for the dual-pane File Manager page.
 *
 * Run against an ISOLATED test server (the test creates/moves/deletes fixture
 * files on accessible servers):
 *   BITBURNER_URL=http://127.0.0.1:18306 node tools/tests/verify-file-manager-browser.mjs
 *
 * Covered:
 *  - sidebar entry order and accessible-server filtering (admin rights, no darkweb)
 *  - two independent panes, responsive two-column/stacked layout
 *  - new-file dialog: slash paths create implicit folders, missing extension rejected
 *  - clicking an editable file opens the Script Editor like nano
 *  - delete + folder disappears when its last file is deleted
 *  - cross-pane drag: folder rows are never drop targets; same server move, cross-server copy
 *  - overwrite confirmation on drag; non-editable files not draggable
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

let cmdCounter = 0;
async function command(type, payload = {}) {
  const res = await fetch(`${BASE}/api/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cmdId: `fm-e2e-${++cmdCounter}-${Date.now()}`,
      type,
      payload,
      sync: true,
    }),
  });
  return res.json();
}

async function getState() {
  return (await (await fetch(`${BASE}/api/state`)).json()).snapshot;
}

function serverData(snapshot, hostname) {
  const entry = snapshot?.modules?.servers?.[hostname];
  return entry?.data ?? entry ?? null;
}

function entriesOf(mapLike) {
  if (!mapLike) return [];
  if (Array.isArray(mapLike)) return mapLike;
  if (Array.isArray(mapLike.data)) return mapLike.data;
  return Object.entries(mapLike);
}

function findContentEntry(snapshot, hostname, path) {
  const server = serverData(snapshot, hostname);
  if (!server) return null;
  for (const field of ["scripts", "textFiles"]) {
    const entry = entriesOf(server[field]).find(
      (item) => Array.isArray(item) && item[0] === path
    );
    if (entry) return entry[1];
  }
  return null;
}

function contentString(entry) {
  if (!entry) return null;
  const data = entry.data ?? entry;
  if (typeof data.code === "string") return data.code;
  if (typeof data.text === "string") return data.text;
  if (typeof entry === "string") return entry;
  return JSON.stringify(entry);
}

async function sleepUntil(fn, timeoutMs = 8000, intervalMs = 120) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(intervalMs);
  }
  return false;
}

const PREFIX = `fm_e2e_${Date.now().toString(36)}`;
const SRC = `${PREFIX}_src`;
const DST = `${PREFIX}_dst`;
const DEL = `${PREFIX}_del`;
const NEW = `${PREFIX}_new`;
const DST2 = `${PREFIX}_dst2`;
const LOCAL_FILE = `${PREFIX}_local.js`;
const ROOT_FILE = `${PREFIX}_root.js`;
const MOVE_CONTENT = "// move source";
const COPY_CONTENT = "// copy source";
const OLD_CONTENT = "old target content";

const before = await getState();
const adminServers = Object.entries(before.modules.servers)
  .map(([hostname, value]) => ({ hostname, data: value?.data ?? value }))
  .filter(
    ({ hostname, data }) =>
      data?.hasAdminRights === true && hostname !== "darkweb"
  )
  .map(({ hostname }) => hostname)
  .sort((a, b) => (a === "home" ? -1 : b === "home" ? 1 : a.localeCompare(b)));
const secondAdmin = adminServers.find((name) => name !== "home");

async function seed(hostname, filename, content) {
  const result = await command("file.write", { hostname, filename, content });
  if (!result.ok)
    throw new Error(
      `fixture file.write failed (${hostname}:${filename}): ${result.error}`
    );
}

await seed("home", `${SRC}/move-me.js`, MOVE_CONTENT);
await seed("home", `${SRC}/copy-me.js`, COPY_CONTENT);
await seed("home", `${DST}/seed.txt`, "seed");
await seed("home", `${DST}/drop-folder/inner.txt`, "inner file");
await seed("home", `${DST}/drop-folder/extra.js`, "// extra");
await seed("home", `${DEL}/a.js`, "// a");
await seed("home", `${DEL}/b.js`, "// b");
if (secondAdmin) {
  await seed(secondAdmin, `${DST2}/seed.txt`, "seed");
  await seed(secondAdmin, `${DST2}/copy-me.js`, OLD_CONTENT);
}
await sleep(400);

const page = await launchPage({ url: `${BASE}/` });

async function paneCount() {
  return page.evaluate(
    `document.querySelectorAll('#root .MuiPaper-outlined').length`
  );
}

async function openFileManager() {
  await page.waitFor(`!!document.body`, { timeoutMs: 10000 });
  await sleep(600);
  await page.evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find((e) => e.innerText.includes('同时进行其他活动'));
    if (b) b.click();
  })()`);
  await sleep(500);
  const clicked = await page.evaluate(`(() => {
    const li = [...document.querySelectorAll('li')].find((e) => e.innerText.trim().replace(/\\s+/g, ' ') === '文件管理器');
    const el = li?.querySelector('[role=button]') || li;
    if (!el) return false;
    el.click();
    return true;
  })()`);
  await page.waitFor(
    `document.querySelectorAll('#root .MuiPaper-outlined').length === 2`,
    { timeoutMs: 10000 }
  );
  await sleep(400);
  return clicked;
}

const paneExists = (idx) =>
  `[...document.querySelectorAll('#root .MuiPaper-outlined')][${idx}]`;

async function clickRow(panel, name) {
  return page.evaluate(`(() => {
    const pane = ${paneExists(panel)};
    if (!pane) return false;
    const rows = [...pane.querySelectorAll('[data-file-manager-item]')];
    const row = rows.find((r) => (r.querySelector('.MuiListItemText-primary')?.textContent || '').trim() === ${JSON.stringify(
      name
    )});
    if (!row) return false;
    const el = row.querySelector('.MuiListItemButton-root') || row.querySelector('[role=button]') || row;
    el.click();
    return true;
  })()`);
}

async function clickPaneButton(panel, text) {
  return page.evaluate(`(() => {
    const pane = ${paneExists(panel)};
    if (!pane) return false;
    const b = [...pane.querySelectorAll('button')].find((e) => e.innerText.trim() === ${JSON.stringify(
      text
    )});
    if (!b) return false;
    b.click();
    return true;
  })()`);
}

async function clickDialogButton(text) {
  return page.evaluate(`(() => {
    const dialog = document.querySelector('[role=dialog]');
    if (!dialog) return false;
    const b = [...dialog.querySelectorAll('button')].find((e) => e.innerText.trim() === ${JSON.stringify(
      text
    )});
    if (!b) return false;
    b.click();
    return true;
  })()`);
}

async function setDialogInput(text) {
  return page.evaluate(`(() => {
    const input = document.querySelector('[role=dialog] input');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(text)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

const dialogText = () =>
  page.evaluate(`document.querySelector('[role=dialog]')?.innerText || ''`);

async function paneRows(panel) {
  return page.evaluate(`(() => {
    const pane = ${paneExists(panel)};
    if (!pane) return [];
    return [...pane.querySelectorAll('[data-file-manager-item]')].map((row) => ({
      name: (row.querySelector('.MuiListItemText-primary')?.textContent || '').trim(),
      meta: (row.querySelector('.MuiListItemText-secondary')?.textContent || '').trim(),
      text: row.innerText.replace(/\\n/g, ' | '),
      hasDraggable: row.querySelectorAll('[draggable="true"]').length,
      deleteLabel: row.querySelector('button[aria-label^="删除"]')?.getAttribute('aria-label') || '',
    }));
  })()`);
}

async function waitPaneRow(panel, name, present = true, timeoutMs = 6000) {
  return sleepUntil(async () => {
    const rows = await paneRows(panel);
    return rows.some((row) => row.name === name) === present;
  }, timeoutMs);
}

async function clickServerInPane(panel, hostname) {
  const ok = await clickRow(panel, hostname);
  await sleep(400);
  return ok;
}

async function clickInlineFolder(panel, name) {
  const ok = await clickRow(panel, name);
  await sleep(400);
  return ok;
}

async function clickBreadcrumb(panel, label) {
  return page.evaluate(`(() => {
    const pane = ${paneExists(panel)};
    if (!pane) return false;
    const b = [...pane.querySelectorAll('button')].find((e) => e.innerText.trim() === ${JSON.stringify(
      label
    )});
    if (!b) return false;
    b.click();
    return true;
  })()`);
}

async function dragStart(panel, name) {
  return page.evaluate(`(() => {
    const pane = ${paneExists(panel)};
    if (!pane) return { ok: false, reason: 'no pane' };
    const rows = [...pane.querySelectorAll('[data-file-manager-item]')];
    const row = rows.find((r) => (r.querySelector('.MuiListItemText-primary')?.textContent || '').trim() === ${JSON.stringify(
      name
    )});
    if (!row) return { ok: false, reason: 'row not found' };
    const dragEl = row.querySelector('[draggable="true"]');
    if (!dragEl) return { ok: false, reason: 'not draggable' };
    const dt = new DataTransfer();
    window.__fmDragDT = dt;
    window.__fmDragEl = dragEl;
    const ev = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt });
    dragEl.dispatchEvent(ev);
    return {
      ok: !ev.defaultPrevented,
      payload: dt.getData('application/x-bitburner-file'),
      types: [...dt.types],
    };
  })()`);
}

async function dragEnd() {
  await page.evaluate(`(() => {
    const el = window.__fmDragEl;
    const dt = window.__fmDragDT;
    if (el && dt) el.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
    window.__fmDragEl = null;
    window.__fmDragDT = null;
  })()`);
  await sleep(150);
}

async function dragOverPane(panel) {
  return page.evaluate(`(() => {
    const pane = ${paneExists(panel)};
    const dt = window.__fmDragDT;
    if (!pane || !dt) return { prevented: false, dropEffect: null };
    const ev = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
    pane.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, dropEffect: dt.dropEffect };
  })()`);
}

async function dragDropPane(panel) {
  await page.evaluate(`(() => {
    const pane = ${paneExists(panel)};
    const dt = window.__fmDragDT;
    if (!pane || !dt) return;
    const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
    pane.dispatchEvent(ev);
  })()`);
  await sleep(400);
}

async function dragOverRow(panel, name) {
  return page.evaluate(`(() => {
    const pane = ${paneExists(panel)};
    const dt = window.__fmDragDT;
    if (!pane || !dt) return { prevented: false, droppedPrevented: false };
    const rows = [...pane.querySelectorAll('[data-file-manager-item]')];
    const row = rows.find((r) => (r.querySelector('.MuiListItemText-primary')?.textContent || '').trim() === ${JSON.stringify(
      name
    )});
    if (!row) return { prevented: false, droppedPrevented: false, reason: 'row not found' };
    const ev = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
    row.dispatchEvent(ev);
    const dropEv = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
    row.dispatchEvent(dropEv);
    return { prevented: ev.defaultPrevented, droppedPrevented: dropEv.defaultPrevented };
  })()`);
}

async function deleteRowFromPane(panel, name) {
  const row = await paneRows(panel);
  if (!row.some((r) => r.name === name))
    return { ok: false, reason: "row missing" };
  const clicked = await page.evaluate(`(() => {
    const pane = ${paneExists(panel)};
    const rows = [...pane.querySelectorAll('[data-file-manager-item]')];
    const row = rows.find((r) => (r.querySelector('.MuiListItemText-primary')?.textContent || '').trim() === ${JSON.stringify(
      name
    )});
    const btn = row?.querySelector('button[aria-label="删除 ' + ${JSON.stringify(
      name
    )} + '"]');
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  if (!clicked) return { ok: false, reason: "delete button missing" };
  const dialogShown = await sleepUntil(
    async () => (await dialogText()).includes("删除文件"),
    4000
  );
  const text = await dialogText();
  const confirmed = await clickDialogButton("删除");
  const closed = await sleepUntil(
    async () => (await dialogText()) === "",
    4000
  );
  const gone = await waitPaneRow(panel, name, false, 4000);
  return {
    ok: dialogShown && confirmed && closed && gone,
    text,
    dialogShown,
    confirmed,
    closed,
    gone,
  };
}

try {
  // 1. Sidebar entry order and default server lists.
  const fmOpened = await openFileManager();
  const sidebarLabels = await page.evaluate(
    `[...document.querySelectorAll('#root li')].map((e) => e.innerText.trim().replace(/\\s+/g, ' ')).filter(Boolean)`
  );
  const terminalIndex = sidebarLabels.indexOf("终端");
  const fmIndex = sidebarLabels.indexOf("文件管理器");
  const editorIndex = sidebarLabels.indexOf("脚本编辑器");
  check(
    "sidebar has File Manager between Terminal and Script Editor",
    fmOpened &&
      terminalIndex >= 0 &&
      fmIndex === terminalIndex + 1 &&
      editorIndex === fmIndex + 1,
    JSON.stringify({
      terminalIndex,
      fmIndex,
      editorIndex,
      sidebarLabels: sidebarLabels.slice(0, 12),
    })
  );
  const defaultPaneTexts = await page.evaluate(
    `[...document.querySelectorAll('#root .MuiPaper-outlined')].map((p) => p.innerText)`
  );
  check(
    "default panes list accessible admin servers and filter darkweb",
    defaultPaneTexts.length === 2 &&
      defaultPaneTexts.every(
        (t) =>
          t.includes("服务器列表") &&
          t.includes("home") &&
          t.includes("打开根目录") &&
          !t.includes("darkweb")
      ) &&
      adminServers.every((name) => defaultPaneTexts[0].includes(name)),
    JSON.stringify({ adminServers, first: defaultPaneTexts[0]?.slice(0, 300) })
  );
  check(
    "both panes are side by side on a wide viewport",
    await page.evaluate(`(() => {
      const p = [...document.querySelectorAll('#root .MuiPaper-outlined')].map((e) => e.getBoundingClientRect());
      return p.length === 2 && Math.abs(p[0].y - p[1].y) < 2 && p[1].x > p[0].x + 100;
    })()`)
  );

  // 2. Enter home root in left pane and verify non-editable files are not draggable.
  await clickServerInPane(0, "home");
  await page.waitFor(
    `${paneExists(0)}?.innerText.includes('当前目录：home:/')`,
    { timeoutMs: 6000 }
  );
  await sleep(350);
  const homeRows = await paneRows(0);
  const nonEditable = homeRows.find((row) => row.meta.includes("不可编辑"));
  check(
    "home root lists folders/files and marks non-editable files non-draggable",
    homeRows.length > 0 && (!nonEditable || nonEditable.hasDraggable === 0),
    JSON.stringify({ nonEditable, rowCount: homeRows.length })
  );

  // 2b. Theme contrast: secondary text, icons and borders must be readable on the game's dark theme.
  const contrastReport = await page.evaluate(`(() => {
    const parse = (value) => {
      const match = value && value.match(/rgba?\\(([^)]+)\\)/);
      if (!match) return null;
      const parts = match[1].split(',').map((part) => parseFloat(part.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };
    const composite = (top, bottom) => ({
      r: top.r * top.a + bottom.r * (1 - top.a),
      g: top.g * top.a + bottom.g * (1 - top.a),
      b: top.b * top.a + bottom.b * (1 - top.a),
      a: 1,
    });
    const effectiveBackground = (el) => {
      const layers = [];
      for (let cur = el; cur; cur = cur.parentElement) {
        const color = parse(getComputedStyle(cur).backgroundColor);
        if (color && color.a > 0) {
          layers.push(color);
          if (color.a >= 1) break;
        }
      }
      let background = { r: 0, g: 0, b: 0, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) background = composite(layers[i], background);
      return background;
    };
    const luminance = (color) => {
      const channel = (v) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
    };
    const contrastOf = (el) => {
      if (!el) return 0;
      const background = effectiveBackground(el);
      const foreground = parse(getComputedStyle(el).color);
      if (!foreground) return 0;
      const fg = composite(foreground, background);
      const l1 = luminance(fg), l2 = luminance(background);
      return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
    };
    const pane = document.querySelectorAll('#root .MuiPaper-outlined')[0];
    const subtitle = [...document.querySelectorAll('p')].find((e) => e.textContent.includes('浏览和管理服务器文件'));
    const rows = [...pane.querySelectorAll('[data-file-manager-item]')];
    const editableRow = rows.find((row) => row.querySelector('.MuiListItemText-secondary')?.textContent.includes('可编辑'));
    const nonEditableRow = rows.find((row) => row.querySelector('.MuiListItemText-secondary')?.textContent.includes('不可编辑'));
    return {
      subtitle: contrastOf(subtitle),
      fileMeta: contrastOf(editableRow?.querySelector('.MuiListItemText-secondary')),
      nonEditablePrimary: contrastOf(nonEditableRow?.querySelector('.MuiListItemText-primary')),
      nonEditableMeta: contrastOf(nonEditableRow?.querySelector('.MuiListItemText-secondary')),
      deleteIcon: contrastOf(editableRow?.querySelector('button[aria-label^="删除"]')),
      breadcrumbSeparator: contrastOf(pane.querySelector('.MuiBreadcrumbs-separator svg')),
      nonEditableOpacity: nonEditableRow ? getComputedStyle(nonEditableRow).opacity : null,
      nonEditableAriaDisabled: nonEditableRow?.querySelector('.MuiListItemButton-root')?.getAttribute('aria-disabled') || null,
    };
  })()`);
  check(
    "file manager text and icons have readable theme contrast",
    contrastReport.subtitle >= 4 &&
      contrastReport.fileMeta >= 4 &&
      contrastReport.nonEditablePrimary >= 4 &&
      contrastReport.nonEditableMeta >= 4 &&
      contrastReport.deleteIcon >= 4 &&
      contrastReport.breadcrumbSeparator >= 4 &&
      contrastReport.nonEditableOpacity === "1" &&
      (!contrastReport.nonEditableAriaDisabled ||
        contrastReport.nonEditableAriaDisabled === "true"),
    JSON.stringify(contrastReport)
  );

  // 3. New file dialog: no extension rejected; slash path creates implicit folders.
  await clickPaneButton(0, "新建");
  const createDialogShown = await sleepUntil(
    async () => (await dialogText()).includes("新建文件"),
    4000
  );
  await setDialogInput("badname");
  await clickDialogButton("创建");
  const invalidText = await dialogText();
  const invalidRejected =
    invalidText.includes("必须填写带扩展名的文件名") &&
    invalidText.includes("新建文件");
  check(
    "new file dialog rejects a filename without extension",
    createDialogShown && invalidRejected,
    JSON.stringify({ createDialogShown, invalidText })
  );
  await setDialogInput(`${NEW}/nested/hello.js`);
  await clickDialogButton("创建");
  const createClosed = await sleepUntil(
    async () => (await dialogText()) === "",
    5000
  );
  const newFolderShown = await waitPaneRow(0, NEW, true, 5000);
  const snapAfterCreate = await getState();
  const createdEntry = findContentEntry(
    snapAfterCreate,
    "home",
    `${NEW}/nested/hello.js`
  );
  check(
    "slash path in new file dialog creates an implicit folder and empty script",
    createClosed &&
      newFolderShown &&
      createdEntry !== null &&
      contentString(createdEntry) === "",
    JSON.stringify({
      createClosed,
      newFolderShown,
      exists: createdEntry !== null,
      content: contentString(createdEntry),
    })
  );

  // Inside a folder, a bare filename must resolve relative to the current directory, not the server root.
  await clickInlineFolder(0, NEW);
  await clickPaneButton(0, "新建");
  await sleepUntil(async () => (await dialogText()).includes("新建文件"), 4000);
  const localDialogText = await dialogText();
  await setDialogInput(LOCAL_FILE);
  await clickDialogButton("创建");
  const localDialogClosed = await sleepUntil(
    async () => (await dialogText()) === "",
    5000
  );
  const localFileShown = await waitPaneRow(0, LOCAL_FILE, true, 5000);
  const snapAfterLocalCreate = await getState();
  const localEntry = findContentEntry(
    snapAfterLocalCreate,
    "home",
    `${NEW}/${LOCAL_FILE}`
  );
  const rootEntry = findContentEntry(snapAfterLocalCreate, "home", LOCAL_FILE);
  check(
    "creating a file inside a folder resolves relative to that current directory",
    localDialogText.includes(`当前目录：home:/${NEW}`) &&
      localDialogClosed &&
      localFileShown &&
      localEntry !== null &&
      rootEntry === null,
    JSON.stringify({
      localDialogText,
      localDialogClosed,
      localFileShown,
      localExists: localEntry !== null,
      rootExists: rootEntry !== null,
    })
  );

  // A leading "/" resolves from the server root even while viewing a subdirectory.
  await clickPaneButton(0, "新建");
  await sleepUntil(async () => (await dialogText()).includes("新建文件"), 4000);
  await setDialogInput(`/${ROOT_FILE}`);
  await clickDialogButton("创建");
  const rootDialogClosed = await sleepUntil(
    async () => (await dialogText()) === "",
    5000
  );
  await sleep(250);
  const snapAfterRootCreate = await getState();
  const absoluteEntry = findContentEntry(
    snapAfterRootCreate,
    "home",
    ROOT_FILE
  );
  const nestedAbsoluteEntry = findContentEntry(
    snapAfterRootCreate,
    "home",
    `${NEW}/${ROOT_FILE}`
  );
  const rootFileInCurrentPane = (await paneRows(0)).some(
    (row) => row.name === ROOT_FILE
  );
  check(
    "leading-slash path creates at the server root instead of the current directory",
    rootDialogClosed &&
      absoluteEntry !== null &&
      nestedAbsoluteEntry === null &&
      !rootFileInCurrentPane,
    JSON.stringify({
      rootDialogClosed,
      rootExists: absoluteEntry !== null,
      nestedRootExists: nestedAbsoluteEntry !== null,
      rootFileInCurrentPane,
    })
  );

  // Open the created file through the file manager -> Script Editor, like nano.
  await clickInlineFolder(0, "nested");
  const clickFileOpened = await clickRow(0, "hello.js");
  const editorOpened = await sleepUntil(
    async () => page.evaluate(`!!document.querySelector('.monaco-editor')`),
    10000
  );
  check(
    "clicking an editable file opens the Script Editor",
    clickFileOpened && editorOpened,
    JSON.stringify({ clickFileOpened, editorOpened })
  );
  await openFileManager();

  // 4. Delete every file inside DEL -> folder disappears from home root.
  await clickServerInPane(0, "home");
  await clickInlineFolder(0, DEL);
  const delA = await deleteRowFromPane(0, "a.js");
  const delB = await deleteRowFromPane(0, "b.js");
  await clickBreadcrumb(0, "home");
  await sleep(400);
  const rootRowsAfterDelete = await paneRows(0);
  const snapAfterDelete = await getState();
  check(
    "deleting all files in a directory removes the folder",
    delA.ok &&
      delB.ok &&
      !rootRowsAfterDelete.some((r) => r.name === DEL) &&
      findContentEntry(snapAfterDelete, "home", `${DEL}/a.js`) === null &&
      findContentEntry(snapAfterDelete, "home", `${DEL}/b.js`) === null,
    JSON.stringify({
      delA,
      delB,
      folderStillListed: rootRowsAfterDelete.some((r) => r.name === DEL),
    })
  );

  // 5. Prepare drag panes: left home/SRC, right home/DST.
  await clickInlineFolder(0, SRC);
  await clickServerInPane(1, "home");
  await clickInlineFolder(1, DST);
  const srcRows = await paneRows(0);
  const dstRows = await paneRows(1);
  check(
    "panes navigate independently into two different directories",
    srcRows.some((r) => r.name === "move-me.js") &&
      srcRows.some((r) => r.name === "copy-me.js") &&
      dstRows.some((r) => r.name === "seed.txt") &&
      dstRows.some((r) => r.name === "drop-folder"),
    JSON.stringify({
      src: srcRows.map((r) => r.name),
      dst: dstRows.map((r) => r.name),
    })
  );
  const folderRow = dstRows.find((r) => r.name === "drop-folder");
  check(
    "folder rows have no drag handle or delete button",
    folderRow && folderRow.hasDraggable === 0 && folderRow.deleteLabel === "",
    JSON.stringify(folderRow)
  );

  // Dropping onto a folder row is ignored (not a drop target).
  const guardStart = await dragStart(0, "copy-me.js");
  await sleep(150);
  const guardOver = await dragOverRow(1, "drop-folder");
  await dragEnd();
  await sleep(400);
  const snapAfterGuard = await getState();
  const guardOk =
    guardStart.ok &&
    guardOver.prevented === false &&
    guardOver.droppedPrevented === false &&
    findContentEntry(snapAfterGuard, "home", `${SRC}/copy-me.js`) !== null &&
    findContentEntry(snapAfterGuard, "home", `${DST}/copy-me.js`) === null &&
    findContentEntry(
      snapAfterGuard,
      "home",
      `${DST}/drop-folder/copy-me.js`
    ) === null;
  check(
    "folder/file rows are not drop targets for cross-pane drag",
    guardOk,
    JSON.stringify({ guardStart, guardOver, dialog: await dialogText() })
  );

  // Same-server drag from SRC to the other pane's current directory DST -> move.
  const moveStart = await dragStart(0, "move-me.js");
  await sleep(150);
  const moveOver = await dragOverPane(1);
  await sleep(150);
  const moveHighlight = await page.evaluate(
    `${paneExists(1)}?.innerText.includes('松开以移动到当前目录')`
  );
  await dragDropPane(1);
  await dragEnd();
  const movedInDst = await waitPaneRow(1, "move-me.js", true, 5000);
  const removedFromSrc = await waitPaneRow(0, "move-me.js", false, 5000);
  const snapAfterMove = await getState();
  check(
    "same-server cross-pane drop moves the file into the other pane's current directory",
    moveStart.ok &&
      moveStart.types.includes("application/x-bitburner-file") &&
      moveOver.prevented &&
      moveHighlight &&
      movedInDst &&
      removedFromSrc &&
      findContentEntry(snapAfterMove, "home", `${SRC}/move-me.js`) === null &&
      contentString(
        findContentEntry(snapAfterMove, "home", `${DST}/move-me.js`)
      ) === MOVE_CONTENT,
    JSON.stringify({
      moveStart,
      moveOver,
      moveHighlight,
      movedInDst,
      removedFromSrc,
      dialog: await dialogText(),
    })
  );

  // Reverse direction: drag the moved file from the right pane back to the left pane's current directory.
  const reverseStart = await dragStart(1, "move-me.js");
  await sleep(150);
  const reverseOver = await dragOverPane(0);
  await sleep(150);
  const reverseHighlight = await page.evaluate(
    `${paneExists(0)}?.innerText.includes('松开以移动到当前目录')`
  );
  await dragDropPane(0);
  await dragEnd();
  const reverseMovedBack = await waitPaneRow(0, "move-me.js", true, 5000);
  const reverseRemovedDst = await waitPaneRow(1, "move-me.js", false, 5000);
  const snapAfterReverse = await getState();
  check(
    "cross-pane drag also moves in the reverse direction (right to left)",
    reverseStart.ok &&
      reverseOver.prevented &&
      reverseHighlight &&
      reverseMovedBack &&
      reverseRemovedDst &&
      contentString(
        findContentEntry(snapAfterReverse, "home", `${SRC}/move-me.js`)
      ) === MOVE_CONTENT &&
      findContentEntry(snapAfterReverse, "home", `${DST}/move-me.js`) === null,
    JSON.stringify({
      reverseStart,
      reverseOver,
      reverseHighlight,
      reverseMovedBack,
      reverseRemovedDst,
    })
  );

  // 6. Cross-server drag -> copy, with overwrite confirmation.
  if (secondAdmin) {
    await clickBreadcrumb(1, "服务器列表");
    await sleep(400);
    await clickServerInPane(1, secondAdmin);
    await clickInlineFolder(1, DST2);
    await waitPaneRow(1, "copy-me.js", true, 5000);

    const copyStart = await dragStart(0, "copy-me.js");
    await sleep(150);
    const copyOver = await dragOverPane(1);
    await sleep(150);
    const copyHighlight = await page.evaluate(
      `${paneExists(1)}?.innerText.includes('松开以复制到当前目录')`
    );
    await dragDropPane(1);
    await dragEnd();
    const overwriteDialogShown = await sleepUntil(
      async () => (await dialogText()).includes("覆盖文件"),
      4000
    );
    const overwriteDialogText = await dialogText();
    const cancelClicked = await clickDialogButton("取消");
    const dialogClosed = await sleepUntil(
      async () => (await dialogText()) === "",
      4000
    );
    await sleep(250);
    const snapAfterCancel = await getState();
    const cancelKeptOld =
      contentString(
        findContentEntry(snapAfterCancel, secondAdmin, `${DST2}/copy-me.js`)
      ) === OLD_CONTENT &&
      findContentEntry(snapAfterCancel, "home", `${SRC}/copy-me.js`) !== null;

    const retryStart = await dragStart(0, "copy-me.js");
    await sleep(150);
    await dragOverPane(1);
    await dragDropPane(1);
    await dragEnd();
    const overwriteDialogShown2 = await sleepUntil(
      async () => (await dialogText()).includes("覆盖文件"),
      4000
    );
    const confirmClicked = await clickDialogButton("确认覆盖");
    const dialogClosed2 = await sleepUntil(
      async () => (await dialogText()) === "",
      5000
    );
    const copied = await sleepUntil(async () => {
      const snap = await getState();
      return (
        contentString(
          findContentEntry(snap, secondAdmin, `${DST2}/copy-me.js`)
        ) === COPY_CONTENT
      );
    }, 5000);
    const snapAfterCopy = await getState();
    const crossServerOk =
      copyStart.ok &&
      copyOver.prevented &&
      copyHighlight &&
      overwriteDialogShown &&
      overwriteDialogText.includes(`${secondAdmin}:/${DST2}/copy-me.js`) &&
      cancelClicked &&
      dialogClosed &&
      cancelKeptOld &&
      retryStart.ok &&
      overwriteDialogShown2 &&
      confirmClicked &&
      dialogClosed2 &&
      copied &&
      findContentEntry(snapAfterCopy, "home", `${SRC}/copy-me.js`) !== null;
    const crossDetail = {
      secondAdmin,
      copyStart,
      copyOver,
      copyHighlight,
      overwriteDialogShown,
      cancelKeptOld,
      overwriteDialogShown2,
      confirmClicked,
      copied,
      sourceStillExists:
        findContentEntry(snapAfterCopy, "home", `${SRC}/copy-me.js`) !== null,
    };
    check(
      "cross-server drag copies (source kept), confirming overwrite dialog before replacing target",
      crossServerOk,
      JSON.stringify(crossDetail)
    );
  } else {
    console.log(
      "SKIP  cross-server drag check (needs at least two admin-right servers)"
    );
  }

  // 7. Narrow viewport stacks the two panes vertically.
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: 760,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(350);
  const stacked = await page.evaluate(`(() => {
    const p = [...document.querySelectorAll('#root .MuiPaper-outlined')].map((e) => e.getBoundingClientRect());
    return p.length === 2 && Math.abs(p[0].x - p[1].x) < 2 && p[1].y > p[0].y + 100;
  })()`);
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(350);
  const sideBySideAgain = await page.evaluate(`(() => {
    const p = [...document.querySelectorAll('#root .MuiPaper-outlined')].map((e) => e.getBoundingClientRect());
    return p.length === 2 && Math.abs(p[0].y - p[1].y) < 2 && p[1].x > p[0].x + 100;
  })()`);
  check(
    "narrow viewport stacks panes into one column and wide restores two columns",
    stacked && sideBySideAgain,
    JSON.stringify({ stacked, sideBySideAgain })
  );

  const exceptions = page.exceptions;
  check(
    "no browser exceptions during file manager flows",
    exceptions.length === 0,
    JSON.stringify(exceptions.slice(0, 5))
  );
} finally {
  await page.close();
}

console.log(
  `\nRESULT: ${passed}/${passed + failed} file manager browser checks passed`
);
process.exit(failed === 0 ? 0 : 1);
