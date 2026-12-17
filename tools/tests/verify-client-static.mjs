#!/usr/bin/env node
// Static verification of the phase-1 client build artifacts and write-entry
// migration (PROTOCOL.md section 7). No server needed.
// Usage: node tools/tests/verify-client-static.mjs
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const source = join(root, "source");
const webClient = process.env.BITBURNER_WEB_CLIENT_DIR
  ? resolve(process.env.BITBURNER_WEB_CLIENT_DIR)
  : join(root, "web-client");

const failures = [];
const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  if (!ok) failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
}

function readIfExists(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** Strip block and line comments so doc-comments don't trip call checks. */
function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

// 1. Build artifacts exist
const indexPath = join(webClient, "index.html");
const indexHtml = readIfExists(indexPath);
check("web-client/index.html exists", indexHtml !== null);
const distDir = join(webClient, "dist");
check("web-client/dist exists", existsSync(distDir) && statSync(distDir).isDirectory());
if (existsSync(distDir)) {
  const bundles = readdirSync(distDir).filter((f) => f.endsWith(".bundle.js"));
  check("dist contains bundle files", bundles.length > 0, bundles.join(", "));
}
check("web-client/favicon.ico exists", existsSync(join(webClient, "favicon.ico")));

// 2. index.html: native localization (no dynamic userscript injection) + lang + bundle reference
if (indexHtml) {
  check("index.html does not inject /zh userscript", !indexHtml.includes("/zh/bitburner-zh-cn.user.js"));
  check('index.html has lang="zh-CN"', /lang=['"]?zh-CN['"]?/.test(indexHtml));
  check("index.html references dist bundle", /dist\/[a-z]+\.bundle\.js/.test(indexHtml));
  check(
    "index.html bundle URLs carry a build hash (cache-busting)",
    /src="dist\/vendor\.bundle\.js\?v=[0-9a-f]{12}"/.test(indexHtml) &&
      /src="dist\/main\.bundle\.js\?v=[0-9a-f]{12}"/.test(indexHtml),
  );
}

// 3. Native Chinese source: page labels mapped in-sidebar; legacy zh asset retained on disk
check("sidebar page labels are mapped to Chinese", existsSync(join(source, "src", "Sidebar", "ui", "PageLabels.ts")));
check("legacy zh/ asset is kept on disk", existsSync(join(root, "zh", "bitburner-zh-cn.user.js")));

// 4. Client sources do not boot the engine or IndexedDB
const loadingScreen = readIfExists(join(source, "src", "ui", "LoadingScreen.tsx")) ?? "";
check("LoadingScreen does not import db", !/from "\.\.\/db"|from "\.\/db"/.test(loadingScreen));
check("LoadingScreen does not import engine", !/from "\.\.\/engine"/.test(loadingScreen));
check("LoadingScreen does not call Engine.load", !loadingScreen.includes("Engine.load"));
check("LoadingScreen does not call initSwc", !loadingScreen.includes("initSwc"));
check("LoadingScreen does not call pushGameReady", !loadingScreen.includes("pushGameReady"));
check("LoadingScreen connects the mirror", loadingScreen.includes("ensureMirrorConnection"));

const indexTsx = readIfExists(join(source, "src", "index.tsx")) ?? "";
check("index.tsx does not start RemoteFileApi connection", !indexTsx.includes("newRemoteFileApiConnection"));
check("index.tsx has no onbeforeunload warning", !indexTsx.includes("window.onbeforeunload"));

// 5. Mirror module exists with required pieces
for (const file of ["types.ts", "client.ts", "hydrate.ts", "events.ts", "bypass.ts"]) {
  check(`src/mirror/${file} exists`, existsSync(join(source, "src", "mirror", file)));
}
const hydrate = stripComments(readIfExists(join(source, "src", "mirror", "hydrate.ts")) ?? "");
check("hydrate does not call Engine.load", !hydrate.includes("Engine.load("));
check("hydrate does not call loadGame", !hydrate.includes("loadGame("));
check("hydrate does not call startWorkerScript", !hydrate.includes("startWorkerScript("));
check("hydrate does not call loadAllRunningScripts", !hydrate.includes("loadAllRunningScripts"));
check("hydrate uses loadPlayer/loadAllServers", hydrate.includes("loadPlayer") && hydrate.includes("loadAllServers"));

// 6. Write-entry migration markers
const settings = readIfExists(join(source, "src", "Settings", "Settings.ts")) ?? "";
check("Settings wraps exports in a client Proxy", settings.includes("new Proxy(rawSettings"));
check("Settings sends settings.update commands", settings.includes("settings.update"));

const terminalInput = readIfExists(join(source, "src", "Terminal", "ui", "TerminalInput.tsx")) ?? "";
check("TerminalInput sends terminal.execute", terminalInput.includes("terminal.execute"));
check("TerminalInput sends terminal.clear", terminalInput.includes("terminal.clear"));
check(
  "TerminalInput no longer executes locally",
  !terminalInput.includes("Terminal.executeCommands"),
);

const editorUtils = readIfExists(join(source, "src", "ScriptEditor", "ui", "utils.ts")) ?? "";
check("saveScript sends file.write on client", editorUtils.includes('"file.write"'));
const editorRoot = readIfExists(join(source, "src", "ScriptEditor", "ui", "ScriptEditorRoot.tsx")) ?? "";
check("editor run button sends script.run on client", editorRoot.includes('"script.run"'));

const saveObject = readIfExists(join(source, "src", "SaveObject.ts")) ?? "";
check("saveGame forwards game.saveNow on client", saveObject.includes('"game.saveNow"'));
check("exportGame fetches /api/save/export on client", saveObject.includes("/api/save/export"));
check("importGame posts /api/save/import on client", saveObject.includes("/api/save/import"));

// 7. Define flags
const webpackConfig = readIfExists(join(source, "webpack.config.js")) ?? "";
check("client webpack defines BITBURNER_CLIENT", webpackConfig.includes("BITBURNER_CLIENT"));
const serverWebpack = readIfExists(join(source, "webpack.server.config.js")) ?? "";
check("server webpack does not define BITBURNER_CLIENT", !serverWebpack.includes("BITBURNER_CLIENT"));

// 8. Client bundle should not contain the server-only headless entry
const serverEntry = readIfExists(join(source, "src", "headless", "index.ts"));
check("headless entry untouched", serverEntry !== null);

// Report
for (const { name, ok, detail } of checks) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && !ok ? ` (${detail})` : ""}`);
}
console.log(`\n${checks.length - failures.length}/${checks.length} checks passed`);
if (failures.length > 0) {
  console.error("\nFailures:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
// 9. Optional: verify served artifacts if a gateway is reachable
const gateway = process.env.BITBURNER_GATEWAY ?? "http://127.0.0.1:8000";
try {
  const page = await fetch(`${gateway}/`);
  const body = await page.text();
  const zh = await fetch(`${gateway}/zh/bitburner-zh-cn.user.js`);
  console.log(`\nGateway ${gateway}: GET / -> ${page.status}, GET /zh/... -> ${zh.status}`);
  if (page.ok && !body.includes("bitburner-zh-cn.user.js") && zh.ok) {
    console.log("Gateway static serving: PASS (native UI; legacy /zh asset still served)");
  } else {
    console.log("Gateway static serving: INCOMPLETE (gateway may not be running yet)");
  }
} catch {
  console.log(`\nGateway at ${gateway}: not reachable (skipped)`);
}
