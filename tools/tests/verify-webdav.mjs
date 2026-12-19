#!/usr/bin/env node
// Isolated regression tests for WebDAV, file-auth, static boundary, slow WS.
import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// Isolated WebDAV/file-server/static/slow-WS regression suite.
// Usage: node tools/tests/verify-webdav.mjs
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), "bb-dav-run-"));
const PORT = 18437;
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = "secret123";

const dataDir = path.join(WORK, "data");
const workspaceDir = path.join(WORK, "workspace");
const webClientDir = path.join(WORK, "web-client");
const zhDir = path.join(WORK, "zh");
const outsideDir = path.join(WORK, "outside");
const configPath = path.join(WORK, "config.json");
fs.mkdirSync(workspaceDir, { recursive: true });
fs.mkdirSync(outsideDir, { recursive: true });
fs.mkdirSync(path.join(webClientDir, "dist"), { recursive: true });
fs.mkdirSync(zhDir, { recursive: true });
fs.writeFileSync(configPath, "{}\n");
fs.writeFileSync(path.join(webClientDir, "index.html"), "<html><body>index</body></html>");
fs.writeFileSync(path.join(webClientDir, "dist", "app.js"), "console.log('app');");
fs.writeFileSync(path.join(zhDir, "zh.js"), "// zh");
fs.writeFileSync(path.join(outsideDir, "secret.txt"), "TOP_SECRET_OUTSIDE\n");
fs.symlinkSync(path.join(outsideDir, "secret.txt"), path.join(workspaceDir, "link-file"));
fs.symlinkSync(outsideDir, path.join(workspaceDir, "link-dir"));
fs.symlinkSync(path.join(outsideDir, "secret.txt"), path.join(webClientDir, "evil.txt"));
fs.symlinkSync(path.join(outsideDir, "secret.txt"), path.join(webClientDir, "dist", "evil-dist.txt"));
fs.symlinkSync(path.join(outsideDir, "secret.txt"), path.join(zhDir, "evil.txt"));
fs.writeFileSync(path.join(workspaceDir, "hello.txt"), "hello workspace\n");
fs.mkdirSync(path.join(workspaceDir, "dir1"), { recursive: true });
fs.writeFileSync(path.join(workspaceDir, "dir1", "a.txt"), "alpha");
fs.mkdirSync(path.join(workspaceDir, "dir1", "sub"), { recursive: true });
fs.writeFileSync(path.join(workspaceDir, "dir1", "sub", "b.txt"), "beta");

const results = [];
let section = "";
function sectionStart(name) {
  section = name;
  console.log(`\n=== ${name} ===`);
}
function assert(name, cond, detail = "") {
  results.push({ ok: !!cond, section, name });
  console.log(`${cond ? "  PASS" : "  FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  return !!cond;
}

function rawReq(method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: PORT, path: urlPath, method, headers },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          resolve({ status: res.statusCode, headers: res.headers, text: buf.toString("utf8"), buf });
        });
      },
    );
    req.on("error", reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

function authHeaders(extra = {}, mode = "bearer") {
  const h = { ...extra };
  if (mode === "bearer") h.Authorization = `Bearer ${TOKEN}`;
  else if (mode === "basic") {
    h.Authorization = `Basic ${Buffer.from(`user:${TOKEN}`).toString("base64")}`;
  } else if (mode === "x") h["X-Bitburner-File-Token"] = TOKEN;
  else if (mode === "none") {
    /* no auth */
  }
  return h;
}

const dav = (method, urlPath, opts = {}) =>
  rawReq(method, urlPath, {
    ...opts,
    headers: authHeaders(opts.headers ?? {}, opts.mode ?? "bearer"),
  });

const sleep = delay;

async function waitFor(desc, fn, timeoutMs = 20000) {
  const start = Date.now();
  let lastErr;
  for (;;) {
    try {
      if (await fn()) return;
    } catch (err) {
      lastErr = err;
    }
    if (Date.now() - start > timeoutMs) throw new Error(`timeout: ${desc}${lastErr ? ` (${lastErr.message})` : ""}`);
    await sleep(150);
  }
}

const gwOut = [];
const gw = spawn("node", [path.join(ROOT, "source", "server", "index.mjs")], {
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: "127.0.0.1",
    REMOTE_API_PORT: "0",
    BITBURNER_CONFIG: configPath,
    BITBURNER_DATA_DIR: dataDir,
    BITBURNER_WORKSPACE_DIR: workspaceDir,
    BITBURNER_WEB_CLIENT_DIR: webClientDir,
    BITBURNER_ZH_DIR: zhDir,
    BITBURNER_FILE_SERVER: "1",
    BITBURNER_FILE_TOKEN: TOKEN,
    BITBURNER_NO_LEGACY_IMPORT: "1",
    BITBURNER_ENGINE_HOST: path.join(ROOT, "tools", "tests", "lib", "webdav-engine-mock.mjs"),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
const collect = (c) => {
  for (const line of String(c).split("\n").filter(Boolean)) {
    gwOut.push(line);
    if (process.env.VERBOSE) console.log(`  [gw] ${line}`);
  }
};
gw.stdout.on("data", collect);
gw.stderr.on("data", collect);

let exitCode = 0;
try {
  await waitFor("gateway up", async () => {
    const r = await rawReq("GET", "/api/version");
    return r.status === 200;
  });
  await waitFor("engine ready", async () => {
    const r = await rawReq("GET", "/api/status");
    const j = JSON.parse(r.text || "{}");
    return j.engineAlive === true;
  });

  // ---------------- auth / REST /files ----------------
  sectionStart("auth + REST /files");
  {
    const noAuth = await rawReq("GET", "/files?server=home");
    assert("REST /files without token → 401", noAuth.status === 401, `HTTP ${noAuth.status}`);
    const bearer = await rawReq("GET", "/files?server=home", { headers: authHeaders({}, "bearer") });
    assert("REST /files Bearer token works", bearer.status === 200 && JSON.parse(bearer.text).ok === true);
    const basic = await rawReq("GET", "/files?server=home", { headers: authHeaders({}, "basic") });
    assert("REST /files Basic password=token works", basic.status === 200, `HTTP ${basic.status}`);
    const xh = await rawReq("GET", "/files?server=home", { headers: authHeaders({}, "x") });
    assert("REST /files X-Bitburner-File-Token works", xh.status === 200, `HTTP ${xh.status}`);
    const davNoAuth = await rawReq("OPTIONS", "/dav/");
    assert("WebDAV without token → 401", davNoAuth.status === 401, `HTTP ${davNoAuth.status}`);
    const davBasic = await dav("OPTIONS", "/dav/", { mode: "basic" });
    assert("WebDAV Basic token works", davBasic.status === 200 && String(davBasic.headers.dav).includes("1"));
    const davX = await dav("OPTIONS", "/dav/", { mode: "x" });
    assert("WebDAV X token works", davX.status === 200);
    // tools/game-files.mjs uses Bearer via BITBURNER_URL/TOKEN
    const proc = spawn(
      "node",
      [path.join(ROOT, "tools", "game-files.mjs"), "put", "cli-test.js", "home"],
      {
        env: { ...process.env, BITBURNER_URL: BASE, BITBURNER_FILE_TOKEN: TOKEN },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    proc.stdin.end("// from cli\n");
    const cliOut = await new Promise((resolve) => {
      let out = "";
      proc.stdout.on("data", (d) => (out += d));
      proc.on("close", (code) => resolve({ code, out }));
    });
    assert("tools/game-files.mjs put still works", cliOut.code === 0 && cliOut.out.includes("OK"), cliOut.out.trim());
  }

  // ---------------- WebDAV root/game/basic methods ----------------
  sectionStart("WebDAV OPTIONS/PROPFIND/GET/PUT/MKCOL/MOVE/COPY/DELETE/PROPPATCH/LOCK/UNLOCK");
  {
    const opt = await dav("OPTIONS", "/dav/");
    assert("OPTIONS /dav/ 200 + Allow", opt.status === 200 && String(opt.headers.allow).includes("PROPFIND"));
    const rootPf = await dav("PROPFIND", "/dav/", { headers: { Depth: "1" } });
    assert(
      "PROPFIND /dav/ lists home/rooted/workspace not noadmin/darkweb",
      rootPf.status === 207 &&
        rootPf.text.includes("/dav/home/") &&
        rootPf.text.includes("/dav/rooted/") &&
        rootPf.text.includes("/dav/workspace/") &&
        !rootPf.text.includes("noadmin") &&
        !rootPf.text.includes("darkweb"),
      `HTTP ${rootPf.status}`,
    );
    const rootGet = await dav("GET", "/dav/");
    assert("GET /dav/ 200", rootGet.status === 200 && rootGet.text.includes("home/"));
    const pfGame = await dav("PROPFIND", "/dav/home/", { headers: { Depth: "1" } });
    assert("PROPFIND /dav/home/ 207", pfGame.status === 207 && pfGame.text.includes("seed.js"));
    const getGame = await dav("GET", "/dav/home/seed.js");
    assert("GET game file", getGame.status === 200 && getGame.text === "// seed");
    const headGame = await dav("HEAD", "/dav/home/seed.js");
    assert("HEAD game file", headGame.status === 200 && headGame.text === "");
    const putGame = await dav("PUT", "/dav/home/new.js", { body: "// new" });
    assert("PUT game file 201", putGame.status === 201, `HTTP ${putGame.status}`);
    const putGame2 = await dav("PUT", "/dav/home/new.js", { body: "// new2" });
    assert("PUT game overwrite 204", putGame2.status === 204, `HTTP ${putGame2.status}`);
    const getNew = await dav("GET", "/dav/home/new.js");
    assert("GET written game file", getNew.text === "// new2");
    const mkcolGame = await dav("MKCOL", "/dav/home/emptydir");
    assert("MKCOL game dir 201", mkcolGame.status === 201, `HTTP ${mkcolGame.status}`);
    const pfEmpty = await dav("PROPFIND", "/dav/home/emptydir", { headers: { Depth: "1" } });
    assert("MKCOL ephemeral dir visible", pfEmpty.status === 207);
    const delGame = await dav("DELETE", "/dav/home/new.js");
    assert("DELETE game file 204", delGame.status === 204);
    const getDeleted = await dav("GET", "/dav/home/new.js");
    assert("GET deleted game file 404", getDeleted.status === 404);
    const pp = await dav("PROPPATCH", "/dav/home/seed.js", {
      body: '<?xml version="1.0"?><d:propertyupdate xmlns:d="DAV:"><d:set><d:prop><d:foo>bar</d:foo></d:prop></d:set></d:propertyupdate>',
    });
    assert("PROPPATCH 207", pp.status === 207 && pp.text.includes("foo"));
    const lock = await dav("LOCK", "/dav/home/seed.js", {
      headers: { Timeout: "Second-120" },
      body: '<?xml version="1.0"?><d:lockinfo xmlns:d="DAV:"><d:lockscope><d:exclusive/></d:lockscope><d:locktype><d:write/></d:locktype></d:lockinfo>',
    });
    assert(
      "LOCK 200 + token + timeout",
      lock.status === 200 && String(lock.headers["lock-token"] ?? "").includes("opaquelocktoken:") && lock.text.includes("Second-120"),
      `HTTP ${lock.status}`,
    );
    const unlock = await dav("UNLOCK", "/dav/home/seed.js", {
      headers: { "Lock-Token": String(lock.headers["lock-token"] ?? "") },
    });
    assert("UNLOCK 204", unlock.status === 204, `HTTP ${unlock.status}`);
    const unrooted = await dav("GET", "/dav/noadmin/locked.js");
    assert("GET unrooted server 404", unrooted.status === 404);
  }

  // ---------------- game MOVE/COPY ----------------
  sectionStart("game MOVE/COPY safety");
  {
    // same path rejected and source intact
    const same = await dav("MOVE", "/dav/home/seed.js", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/home/seed.js` },
    });
    assert("game MOVE same path rejected 4xx", same.status >= 400 && same.status < 500, `HTTP ${same.status}`);
    const seedAfter = await dav("GET", "/dav/home/seed.js");
    assert("game same-path source still exists", seedAfter.status === 200 && seedAfter.text === "// seed");
    const sameCopy = await dav("COPY", "/dav/home/seed.js", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/home/seed.js` },
    });
    assert("game COPY same path rejected 4xx", sameCopy.status >= 400 && sameCopy.status < 500, `HTTP ${sameCopy.status}`);
    // dir into own subpath rejected
    const intoSelf = await dav("COPY", "/dav/home/dir", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/home/dir/sub/copy` },
    });
    assert("game COPY dir into child rejected 4xx", intoSelf.status >= 400 && intoSelf.status < 500, `HTTP ${intoSelf.status}`);
    const intoSelfMove = await dav("MOVE", "/dav/home/dir", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/home/dir/sub/moved` },
    });
    assert("game MOVE dir into child rejected 4xx", intoSelfMove.status >= 400 && intoSelfMove.status < 500, `HTTP ${intoSelfMove.status}`);
    // home -> rooted file MOVE
    await dav("PUT", "/dav/home/tomove.js", { body: "// move me" });
    const mv = await dav("MOVE", "/dav/home/tomove.js", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/rooted/tomove.js` },
    });
    assert("game MOVE home→rooted 201", mv.status === 201, `HTTP ${mv.status} ${mv.text}`);
    const srcGone = await dav("GET", "/dav/home/tomove.js");
    const dstThere = await dav("GET", "/dav/rooted/tomove.js");
    assert("game MOVE source deleted, dest written", srcGone.status === 404 && dstThere.status === 200 && dstThere.text === "// move me");
    // home -> rooted COPY file
    const cp = await dav("COPY", "/dav/home/seed.js", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/rooted/seed-copy.js` },
    });
    assert("game COPY file 201", cp.status === 201, `HTTP ${cp.status} ${cp.text}`);
    const seedCopy = await dav("GET", "/dav/rooted/seed-copy.js");
    const seedOrig = await dav("GET", "/dav/home/seed.js");
    assert("game COPY dest exists and source preserved", seedCopy.text === "// seed" && seedOrig.status === 200);
    // directory COPY home -> rooted
    const cpDir = await dav("COPY", "/dav/home/dir", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/rooted/dircopy` },
    });
    assert("game COPY dir 201", cpDir.status === 201, `HTTP ${cpDir.status} ${cpDir.text}`);
    const cpDirFile = await dav("GET", "/dav/rooted/dircopy/inside.txt");
    assert("game COPY dir content present", cpDirFile.status === 200 && cpDirFile.text === "inside");
    // overwrite F -> 412
    const owF = await dav("COPY", "/dav/home/seed.js", {
      headers: {
        Destination: `http://127.0.0.1:${PORT}/dav/rooted/seed-copy.js`,
        Overwrite: "F",
      },
    });
    assert("game COPY overwrite F → 412", owF.status === 412, `HTTP ${owF.status}`);
    // write failure rollback: source has seed + fail-write? simulate dest write failing via special source name
    await dav("PUT", "/dav/home/fail-src.js", { body: "// fails" });
    const failCopy = await dav("COPY", "/dav/home/fail-src.js", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/rooted/fail-src.js` },
    });
    assert("game COPY simulated write failure → 400", failCopy.status === 400, `HTTP ${failCopy.status}`);
    const failSrcStill = await dav("GET", "/dav/home/fail-src.js");
    assert("game COPY failure keeps source", failSrcStill.status === 200 && failSrcStill.text === "// fails");
    // partial directory write failure rolls back already-written targets
    await dav("PUT", "/dav/home/rollback-dir/a.txt", { body: "A" });
    await dav("PUT", "/dav/home/rollback-dir/fail-rollback.js", { body: "B" });
    const failDirCopy = await dav("COPY", "/dav/home/rollback-dir", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/rooted/rollback-copy` },
    });
    assert("game dir COPY partial failure → 400", failDirCopy.status === 400, `HTTP ${failDirCopy.status}`);
    const rolledBack = await dav("GET", "/dav/rooted/rollback-copy/a.txt");
    assert("game dir COPY failure rolls back written target", rolledBack.status === 404, `HTTP ${rolledBack.status}`);
    const dirSourceStill = await dav("GET", "/dav/home/rollback-dir/a.txt");
    assert("game dir COPY failure keeps source files", dirSourceStill.status === 200 && dirSourceStill.text === "A");
    const failMove = await dav("MOVE", "/dav/home/rollback-dir", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/rooted/rollback-move` },
    });
    assert("game dir MOVE partial failure → 400", failMove.status === 400, `HTTP ${failMove.status}`);
    const moveRolledBack = await dav("GET", "/dav/rooted/rollback-move/a.txt");
    const moveSourceStill = await dav("GET", "/dav/home/rollback-dir/a.txt");
    assert(
      "game dir MOVE failure does not delete source and rolls back targets",
      moveRolledBack.status === 404 && moveSourceStill.status === 200 && moveSourceStill.text === "A",
    );
  }

  // ---------------- workspace normal operations ----------------
  sectionStart("workspace normal read/write/MKCOL/MOVE/COPY/DELETE + overwrite F");
  {
    const pf = await dav("PROPFIND", "/dav/workspace/", { headers: { Depth: "1" } });
    assert("workspace PROPFIND 207 lists files", pf.status === 207 && pf.text.includes("hello.txt"));
    const get = await dav("GET", "/dav/workspace/hello.txt");
    assert("workspace GET file", get.status === 200 && get.text === "hello workspace\n");
    const head = await dav("HEAD", "/dav/workspace/hello.txt");
    assert("workspace HEAD file", head.status === 200 && head.text === "");
    const list = await dav("GET", "/dav/workspace/");
    assert("workspace GET dir listing", list.status === 200 && list.text.includes("hello.txt"));
    const put = await dav("PUT", "/dav/workspace/nested/deep/new.txt", { body: "deep body" });
    assert("workspace PUT creates parents 201", put.status === 201, `HTTP ${put.status} ${put.text}`);
    const put2 = await dav("PUT", "/dav/workspace/nested/deep/new.txt", { body: "deep body 2" });
    assert("workspace PUT overwrite 204", put2.status === 204);
    const mk = await dav("MKCOL", "/dav/workspace/newdir");
    assert("workspace MKCOL 201", mk.status === 201, `HTTP ${mk.status}`);
    const mk2 = await dav("MKCOL", "/dav/workspace/newdir");
    assert("workspace MKCOL existing 405", mk2.status === 405, `HTTP ${mk2.status}`);
    const mkMissing = await dav("MKCOL", "/dav/workspace/missing-parent/child");
    assert("workspace MKCOL missing parent 409", mkMissing.status === 409, `HTTP ${mkMissing.status}`);
    const cp = await dav("COPY", "/dav/workspace/dir1", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/dir1-copy` },
    });
    assert("workspace COPY dir 201", cp.status === 201, `HTTP ${cp.status} ${cp.text}`);
    const cpContent = await dav("GET", "/dav/workspace/dir1-copy/sub/b.txt");
    assert("workspace COPY content", cpContent.status === 200 && cpContent.text === "beta");
    const cpOw = await dav("COPY", "/dav/workspace/hello.txt", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/dir1-copy/sub/b.txt` },
    });
    assert("workspace COPY overwrite 204", cpOw.status === 204, `HTTP ${cpOw.status}`);
    const cpOwContent = await dav("GET", "/dav/workspace/dir1-copy/sub/b.txt");
    assert("workspace COPY overwrite content", cpOwContent.text === "hello workspace\n");
    const owF = await dav("COPY", "/dav/workspace/hello.txt", {
      headers: {
        Destination: `http://127.0.0.1:${PORT}/dav/workspace/dir1-copy/sub/b.txt`,
        Overwrite: "F",
      },
    });
    assert("workspace COPY overwrite F → 412", owF.status === 412, `HTTP ${owF.status}`);
    const same = await dav("MOVE", "/dav/workspace/hello.txt", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/hello.txt` },
    });
    assert("workspace MOVE same path rejected 4xx", same.status >= 400 && same.status < 500, `HTTP ${same.status}`);
    const helloStill = await dav("GET", "/dav/workspace/hello.txt");
    assert("workspace same-path source still exists", helloStill.status === 200);
    const selfSub = await dav("COPY", "/dav/workspace/dir1", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/dir1/sub/inner` },
    });
    assert("workspace COPY dir into itself 4xx", selfSub.status >= 400 && selfSub.status < 500, `HTTP ${selfSub.status}`);
    const mv = await dav("MOVE", "/dav/workspace/nested/deep/new.txt", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/moved.txt` },
    });
    assert("workspace MOVE 201", mv.status === 201, `HTTP ${mv.status} ${mv.text}`);
    const movedGet = await dav("GET", "/dav/workspace/moved.txt");
    const oldGet = await dav("GET", "/dav/workspace/nested/deep/new.txt");
    assert("workspace MOVE moved and source gone", movedGet.text === "deep body 2" && oldGet.status === 404);
    // MOVE overwrite existing directory
    const mvDir = await dav("MOVE", "/dav/workspace/dir1-copy", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/dir1` },
    });
    assert("workspace MOVE dir overwrite 204", mvDir.status === 204, `HTTP ${mvDir.status} ${mvDir.text}`);
    const replaced = await dav("GET", "/dav/workspace/dir1/sub/b.txt");
    assert("workspace MOVE overwrite replaced old target", replaced.status === 200 && replaced.text === "hello workspace\n");
    const oldMoved = await dav("GET", "/dav/workspace/dir1-copy/a.txt");
    assert("workspace MOVE overwrite old source path gone", oldMoved.status === 404);
    const del = await dav("DELETE", "/dav/workspace/dir1");
    assert("workspace DELETE dir 204", del.status === 204);
    const delNotFound = await dav("GET", "/dav/workspace/dir1");
    assert("workspace DELETE dir gone", delNotFound.status === 404);
    // read-only parent failure: old target and source preserved
    fs.mkdirSync(path.join(workspaceDir, "ro"), { recursive: true });
    fs.writeFileSync(path.join(workspaceDir, "ro", "target.txt"), "OLD_TARGET");
    fs.writeFileSync(path.join(workspaceDir, "ro-src.txt"), "SOURCE_DATA");
    fs.chmodSync(path.join(workspaceDir, "ro"), 0o555);
    const failMv = await dav("MOVE", "/dav/workspace/ro-src.txt", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/ro/target.txt` },
    });
    const srcStill = fs.readFileSync(path.join(workspaceDir, "ro-src.txt"), "utf8");
    const oldTarget = fs.readFileSync(path.join(workspaceDir, "ro", "target.txt"), "utf8");
    assert(
      "workspace MOVE failure returns error, keeps source and old target",
      failMv.status >= 400 && srcStill === "SOURCE_DATA" && oldTarget === "OLD_TARGET",
      `HTTP ${failMv.status}`,
    );
    fs.chmodSync(path.join(workspaceDir, "ro"), 0o755);
    const leftovers = fs.readdirSync(workspaceDir).filter((n) => n.includes(".tmp") || n.includes(".bak"));
    assert("workspace has no leftover temp/backup files", leftovers.length === 0, leftovers.join(","));
  }

  // ---------------- workspace symlink rejection ----------------
  sectionStart("workspace symlink escape rejection");
  {
    const secretPath = path.join(outsideDir, "secret.txt");
    const before = fs.readFileSync(secretPath, "utf8");
    const cases = [];
    const getLink = await dav("GET", "/dav/workspace/link-file");
    cases.push(["GET symlink", getLink.status === 403]);
    const getViaDir = await dav("GET", "/dav/workspace/link-dir/secret.txt");
    cases.push(["GET via symlink dir", getViaDir.status === 403]);
    const pfLink = await dav("PROPFIND", "/dav/workspace/link-file", { headers: { Depth: "0" } });
    cases.push(["PROPFIND symlink", pfLink.status === 403]);
    const pfLinkDir = await dav("PROPFIND", "/dav/workspace/link-dir", { headers: { Depth: "1" } });
    cases.push(["PROPFIND symlink dir", pfLinkDir.status === 403]);
    const putLink = await dav("PUT", "/dav/workspace/link-file", { body: "HACKED" });
    cases.push(["PUT symlink target", putLink.status === 403]);
    const putViaDir = await dav("PUT", "/dav/workspace/link-dir/new.txt", { body: "HACKED" });
    cases.push(["PUT via symlink dir", putViaDir.status === 403]);
    const mkLink = await dav("MKCOL", "/dav/workspace/link-dir/newdir");
    cases.push(["MKCOL via symlink dir", mkLink.status === 403]);
    const delLink = await dav("DELETE", "/dav/workspace/link-file");
    cases.push(["DELETE symlink", delLink.status === 403]);
    const delViaDir = await dav("DELETE", "/dav/workspace/link-dir/secret.txt");
    cases.push(["DELETE via symlink dir", delViaDir.status === 403]);
    // subtree symlink on DELETE parent dir
    fs.mkdirSync(path.join(workspaceDir, "mixed"), { recursive: true });
    fs.writeFileSync(path.join(workspaceDir, "mixed", "ok.txt"), "ok");
    fs.symlinkSync(secretPath, path.join(workspaceDir, "mixed", "bad-link"));
    const delMixed = await dav("DELETE", "/dav/workspace/mixed");
    cases.push(["DELETE dir containing symlink rejected", delMixed.status === 403]);
    // MOVE/COPY with symlink source/destination/dest parent
    const cpLink = await dav("COPY", "/dav/workspace/link-file", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/copied.txt` },
    });
    cases.push(["COPY symlink source", cpLink.status === 403]);
    const mvLink = await dav("MOVE", "/dav/workspace/link-dir", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/moved-dir` },
    });
    cases.push(["MOVE symlink source", mvLink.status === 403]);
    const cpSub = await dav("COPY", "/dav/workspace/mixed", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/mixed-copy` },
    });
    cases.push(["COPY subtree containing symlink", cpSub.status === 403]);
    const mvToLink = await dav("COPY", "/dav/workspace/hello.txt", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/link-dir/escape.txt` },
    });
    cases.push(["COPY to path under symlink dir", mvToLink.status === 403]);
    const cpOntoLink = await dav("COPY", "/dav/workspace/hello.txt", {
      headers: { Destination: `http://127.0.0.1:${PORT}/dav/workspace/link-file` },
    });
    cases.push(["COPY onto symlink dest", cpOntoLink.status === 403]);
    // encoded traversal segment
    const enc = await dav("GET", "/dav/workspace/..%2f..%2fetc%2fpasswd");
    cases.push(["encoded traversal rejected 400", enc.status === 400]);
    const encRaw = await dav("GET", "/dav/workspace/%2e%2e/%2e%2e/etc/passwd");
    cases.push([
      "URL-normalized traversal cannot read outside file",
      !encRaw.text.includes("root:") && !encRaw.text.includes("TOP_SECRET"),
    ]);
    for (const [name, ok] of cases) assert(name, ok);
    const after = fs.readFileSync(secretPath, "utf8");
    assert("external secret unchanged after all attacks", before === after);
    assert("outside dir has no new files", fs.readdirSync(outsideDir).join(",") === "secret.txt");
    // PROPFIND parent listing skips symlinks
    const pfRoot = await dav("PROPFIND", "/dav/workspace/", { headers: { Depth: "1" } });
    assert(
      "workspace PROPFIND skips symlink entries",
      pfRoot.status === 207 && !pfRoot.text.includes("link-file") && !pfRoot.text.includes("link-dir"),
    );
  }

  // ---------------- static boundary ----------------
  sectionStart("static handler boundary");
  {
    const idx = await rawReq("GET", "/");
    assert("GET / serves index", idx.status === 200 && idx.text.includes("index"));
    const dist = await rawReq("GET", "/dist/app.js");
    assert("GET /dist/app.js works", dist.status === 200 && dist.text.includes("console.log"));
    const zh = await rawReq("GET", "/zh/zh.js");
    assert("GET /zh/zh.js works", zh.status === 200 && zh.text === "// zh");
    const trav1 = await rawReq("GET", "/zh/..%2f..%2foutside%2fsecret.txt");
    assert("static traversal /zh blocked", trav1.status !== 200 || !trav1.text.includes("TOP_SECRET"));
    const trav2 = await rawReq("GET", "/dist/..%2f..%2foutside%2fsecret.txt");
    assert("static traversal /dist blocked", trav2.status !== 200 || !trav2.text.includes("TOP_SECRET"));
    const nul = await rawReq("GET", "/zh/zh.js%00.txt");
    assert("static NUL byte rejected 400", nul.status === 400, `HTTP ${nul.status}`);
    const badEnc = await rawReq("GET", "/zh/%E0%A4%A");
    assert("static malformed encoding rejected 400", badEnc.status === 400, `HTTP ${badEnc.status}`);
    const symWeb = await rawReq("GET", "/evil.txt");
    assert("static symlink in web-client blocked", symWeb.status !== 200 || !symWeb.text.includes("TOP_SECRET"), `HTTP ${symWeb.status}`);
    const symDist = await rawReq("GET", "/dist/evil-dist.txt", { headers: { "Accept-Encoding": "gzip" } });
    assert("static symlink in dist blocked", symDist.status !== 200 || !symDist.text.includes("TOP_SECRET"), `HTTP ${symDist.status}`);
    const symZh = await rawReq("GET", "/zh/evil.txt");
    assert("static symlink in zh blocked", symZh.status !== 200 || !symZh.text.includes("TOP_SECRET"), `HTTP ${symZh.status}`);
    const spa = await rawReq("GET", "/scripts/page", { headers: { Accept: "text/html" } });
    assert("SPA fallback works", spa.status === 200 && spa.text.includes("index"));
    const missing = await rawReq("GET", "/dist/nope.js");
    assert("missing /dist asset 404", missing.status === 404);
    const api = await rawReq("GET", "/api/version");
    assert("/api not swallowed by static", api.status === 200 && JSON.parse(api.text).ok === true);
    const wsPlain = await rawReq("GET", "/ws");
    assert("/ws not swallowed by static", wsPlain.status === 426);
  }
} catch (err) {
  console.error("TEST ERROR:", err);
  exitCode = 1;
} finally {
  gw.kill("SIGTERM");
  await sleep(700);
  if (gw.exitCode === null) gw.kill("SIGKILL");
  try {
    fs.chmodSync(path.join(workspaceDir, "ro"), 0o755);
  } catch {}
  const failed = results.filter((r) => !r.ok);
  console.log(`\nTOTAL: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log("FAILED:");
    for (const f of failed) console.log(` - [${f.section}] ${f.name}`);
    exitCode = 1;
  }
  if (exitCode === 0) fs.rmSync(WORK, { recursive: true, force: true });
  if (exitCode) {
    console.log("\nLast gateway log lines:");
    for (const line of gwOut.slice(-30)) console.log(`  [gw] ${line}`);
  }
}
process.exit(exitCode);
