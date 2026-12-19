/**
 * Static file serving for the web client (built by another agent into
 * build/web-client/) plus the project zh/ localization assets.
 *
 * Routes:
 *   /            → build/web-client/index.html
 *   /index.html  → build/web-client/index.html
 *   /dist/*      → build/web-client/dist/*
 *   /zh/*        → project zh/*
 *   anything else → build/web-client/<path> if present, else SPA fallback to index.html
 *                   (404 instead when the path looks like a file with an extension)
 * If build/web-client/index.html is missing (client not built yet) → 503 hint text.
 * Path traversal is blocked by rejecting malformed/escaping paths and by
 * checking realpath containment so symlinks cannot escape the asset roots.
 */
import { createReadStream, existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { corsHeaders } from "./util.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".eot": "application/vnd.ms-fontobject",
  ".gz": "application/gzip",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".xml": "application/xml",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".user.js": "text/javascript; charset=utf-8",
};

/** Safely percent-decode a URL path; null on malformed input or NUL bytes. */
function decodeUrlPath(urlPath) {
  if (typeof urlPath !== "string") return null;
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  return decoded;
}

/** Resolve urlPath under baseDir, blocking traversal outside baseDir. */
function safeJoin(baseDir, urlPath) {
  const decoded = decodeUrlPath(urlPath);
  if (decoded === null) return null;
  // Reject explicit parent-directory segments outright.
  if (decoded.split("/").some((part) => part === "..")) return null;
  const normalized = path.posix.normalize("/" + decoded);
  const baseResolved = path.resolve(baseDir);
  const full = path.resolve(baseResolved, "." + normalized);
  if (full !== baseResolved && !full.startsWith(baseResolved + path.sep)) return null;
  return full;
}

/** Return the real path of filePath only if it resolves inside baseDir. */
function realPathInside(filePath, baseDir) {
  let realBase;
  try {
    realBase = realpathSync(baseDir);
  } catch {
    return null;
  }
  let realFile;
  try {
    realFile = realpathSync(filePath);
  } catch {
    return null;
  }
  if (realFile !== realBase && !realFile.startsWith(realBase + path.sep)) return null;
  return realFile;
}

export function createStaticHandler({ webClientDir, zhDir, log }) {
  const notBuilt = (res) => {
    res.writeHead(503, {
      ...corsHeaders(),
      "Content-Type": "text/plain; charset=utf-8",
    });
    res.end(
      "web client is not built yet.\n" +
        "Build the client into build/web-client/ (see project docs) and restart the gateway; the engine APIs under /api and /ws are unaffected.\n",
    );
  };

  const webRoot = path.resolve(webClientDir);
  const zhRoot = path.resolve(zhDir);
  const distRoot = path.join(webRoot, "dist");
  const indexHtml = path.join(webRoot, "index.html");

  function sendFile(res, filePath, baseDir, { status = 200, cacheControl = "no-cache", contentEncoding } = {}) {
    if (!filePath) return false;
    const realFile = realPathInside(filePath, baseDir);
    if (!realFile) return false;
    let stat;
    try {
      stat = statSync(realFile);
      if (!stat.isFile()) return false;
    } catch {
      return false;
    }
    const ext = path.extname(realFile).toLowerCase();
    const type = MIME[ext] ?? "application/octet-stream";
    res.writeHead(status, {
      ...corsHeaders(),
      "Content-Type": type,
      "Content-Length": stat.size,
      "Cache-Control": cacheControl,
      ...(contentEncoding ? { "Content-Encoding": contentEncoding } : {}),
    });
    if (res.req?.method === "HEAD") {
      res.end();
      return true;
    }
    const stream = createReadStream(realFile);
    stream.on("error", () => {
      if (!res.writableEnded) res.destroy();
    });
    stream.pipe(res);
    return true;
  }

  function sendNotFound(res) {
    res.writeHead(404, { ...corsHeaders(), "Content-Type": "text/plain; charset=utf-8" });
    res.end("not found\n");
  }

  function sendBadPath(res) {
    res.writeHead(400, { ...corsHeaders(), "Content-Type": "text/plain; charset=utf-8" });
    res.end("bad path\n");
  }

  return function handleStatic(req, res, pathname) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { ...corsHeaders(), "Content-Type": "text/plain; charset=utf-8", Allow: "GET,HEAD" });
      res.end("method not allowed\n");
      return true;
    }

    // zh/ assets live in the project directory and are independent of the
    // build/web-client build; serve them even before the client exists.
    if (pathname.startsWith("/zh/")) {
      const file = safeJoin(zhRoot, pathname.slice("/zh/".length));
      if (!file) {
        sendBadPath(res);
        return true;
      }
      if (sendFile(res, file, zhRoot, { cacheControl: "max-age=300" })) return true;
      sendNotFound(res);
      return true;
    }

    // Everything below serves from the (possibly not yet built) build/web-client.
    if (!existsSync(indexHtml)) {
      log?.warn?.(`static request ${pathname} but ${indexHtml} missing`);
      notBuilt(res);
      return true;
    }

    // Exact mappings first.
    if (pathname === "/" || pathname === "/index.html") {
      if (!sendFile(res, indexHtml, webRoot, { cacheControl: "no-cache" })) sendNotFound(res);
      return true;
    }

    if (pathname === "/favicon.ico") {
      if (sendFile(res, path.join(webRoot, "favicon.ico"), webRoot, { cacheControl: "max-age=86400" })) return true;
      if (sendFile(res, path.join(distRoot, "favicon.ico"), webRoot, { cacheControl: "max-age=86400" })) return true;
      sendNotFound(res);
      return true;
    }

    if (pathname.startsWith("/dist/")) {
      const file = safeJoin(distRoot, pathname.slice("/dist/".length));
      if (!file) {
        sendBadPath(res);
        return true;
      }
      if (sendFile(res, file, webRoot, { cacheControl: "public, max-age=3600" })) return true;
      // precompressed twin: /dist/foo.js → dist/foo.js.gz
      const gz = `${file}.gz`;
      if (String(req.headers["accept-encoding"] ?? "").includes("gzip") && sendFile(res, gz, webRoot, {
        cacheControl: "public, max-age=3600",
        contentEncoding: "gzip",
      })) {
        return true;
      }
      sendNotFound(res);
      return true;
    }

    // Generic: try to serve build/web-client/<path> directly.
    const direct = safeJoin(webRoot, pathname);
    if (direct && sendFile(res, direct, webRoot, { cacheControl: "no-cache" })) return true;

    // SPA fallback for navigation requests without a file extension.
    const lastSegment = pathname.split("/").pop() ?? "";
    const looksLikeFile = lastSegment.includes(".");
    const acceptsHtml = String(req.headers.accept ?? "").includes("text/html");
    if (!looksLikeFile || acceptsHtml) {
      if (sendFile(res, indexHtml, webRoot, { cacheControl: "no-cache" })) return true;
      sendNotFound(res);
      return true;
    }
    sendNotFound(res);
    return true;
  };
}
