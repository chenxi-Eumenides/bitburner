#!/usr/bin/env node
/**
 * Convenience CLI for the optional Bitburner file server.
 *
 * Enable the server first:
 *   BITBURNER_FILE_SERVER=1 tools/bitburner.sh restart
 *   # optional token: BITBURNER_FILE_TOKEN=secret ...
 *
 * Usage:
 *   node tools/game-files.mjs ls [server]
 *   node tools/game-files.mjs get <path> [server] [outputFile]
 *   node tools/game-files.mjs put <path> [server] [inputFile|-]   (default stdin)
 *   node tools/game-files.mjs rm <path> [server]
 *
 * Env: BITBURNER_URL (default http://127.0.0.1:8000), BITBURNER_FILE_TOKEN.
 */
import fs from "node:fs";

const BASE = (process.env.BITBURNER_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const TOKEN = process.env.BITBURNER_FILE_TOKEN ?? "";
const args = process.argv.slice(2);
const [cmd, ...rest] = args;

function usage() {
  console.error("usage: game-files.mjs ls [server] | get <path> [server] [out] | put <path> [server] [in|-] | rm <path> [server]");
  process.exit(2);
}
function headers(extra = {}) {
  const h = { ...extra };
  if (TOKEN) h.Authorization = `Bearer ${TOKEN}`;
  return h;
}
function encodePath(p) {
  return p
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}
function fileUrl(path, server) {
  const base = `${BASE}/files${path ? "/" + encodePath(path) : ""}`;
  return `${base}?server=${encodeURIComponent(server)}`;
}
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks);
}

try {
  if (cmd === "ls") {
    const server = rest[0] ?? "home";
    const res = await fetch(fileUrl("", server), { headers: headers() });
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    for (const file of body.files ?? []) {
      console.log(`${file.kind === "script" ? "S" : "T"} ${String(file.size).padStart(8)}  ${file.path}`);
    }
  } else if (cmd === "get") {
    const filePath = rest[0];
    if (!filePath) usage();
    const server = rest[1] ?? "home";
    const outFile = rest[2] ?? null;
    const res = await fetch(fileUrl(filePath, server), { headers: headers() });
    const text = await res.text();
    if (!res.ok) throw new Error(text);
    if (outFile) {
      fs.writeFileSync(outFile, text, "utf8");
      console.error(`wrote ${outFile} (${Buffer.byteLength(text)} bytes)`);
    } else {
      process.stdout.write(text);
      if (!text.endsWith("\n")) process.stdout.write("\n");
    }
  } else if (cmd === "put") {
    const filePath = rest[0];
    if (!filePath) usage();
    const server = rest[1] ?? "home";
    const input = rest[2];
    const content = !input || input === "-" ? await readStdin() : fs.readFileSync(input);
    const res = await fetch(fileUrl(filePath, server), {
      method: "PUT",
      headers: headers({ "Content-Type": "text/plain; charset=utf-8" }),
      body: content,
    });
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    console.log(`OK ${server}:${filePath} (${body.bytes} bytes, overwritten=${body.overwritten})`);
  } else if (cmd === "rm") {
    const filePath = rest[0];
    if (!filePath) usage();
    const server = rest[1] ?? "home";
    const res = await fetch(fileUrl(filePath, server), { method: "DELETE", headers: headers() });
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    console.log(`OK deleted ${server}:${filePath}`);
  } else {
    usage();
  }
} catch (error) {
  console.error(`game-files: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
