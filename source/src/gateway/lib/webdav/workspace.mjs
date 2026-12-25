/**
 * Host-directory workspace backend for WebDAV (/dav/workspace).
 *
 * Security: the workspace root is resolved to its real path once and pinned.
 * Every access walks each path component with lstat and rejects symlinks and
 * any realpath escape from the root. Writes use O_NOFOLLOW temp files renamed
 * atomically into place; directory creation is stepped one component at a
 * time; MOVE/COPY stage content in the destination's directory and swap with
 * backup/rename so failures restore the old target and never drop the source.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { BodyTooLargeError, readBody, writeJson } from "../util.mjs";
import {
  davHeaders,
  encodeDavHref,
  multistatusXml,
  propResponseXml,
  WORKSPACE_SEGMENT,
} from "./shared.mjs";

function workspaceContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".js":
    case ".mjs":
    case ".cjs":
    case ".jsx":
      return "text/javascript; charset=utf-8";
    case ".ts":
    case ".tsx":
      return "text/plain; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".md":
      return "text/markdown; charset=utf-8";
    case ".txt":
    case ".log":
    case ".css":
    case ".html":
    case ".xml":
    case ".yml":
    case ".yaml":
      return "text/plain; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

async function lstatOrNull(target) {
  try {
    return await fsp.lstat(target);
  } catch (err) {
    if (err && err.code === "ENOENT") return null;
    throw err;
  }
}

function badPath(segments) {
  if (!Array.isArray(segments)) return true;
  return segments.some(
    (part) =>
      typeof part !== "string" ||
      part === "" ||
      part === "." ||
      part === ".." ||
      part.includes("/") ||
      part.includes("\0"),
  );
}

function siblingTempName(target, suffix) {
  return path.join(
    path.dirname(target),
    `.${path.basename(target)}.${randomUUID().slice(0, 12)}.${suffix}`,
  );
}

export function createWorkspaceBackend({ config, log }) {
  const configuredRoot = path.resolve(
    config.workspaceDir || path.join(config.root || process.cwd(), "data", "workspace"),
  );
  if (config.fileServerEnabled) fs.mkdirSync(configuredRoot, { recursive: true });
  let workspaceRoot = configuredRoot;
  try {
    workspaceRoot = fs.realpathSync(configuredRoot);
  } catch {
    workspaceRoot = configuredRoot;
  }

  async function verifyRoot() {
    try {
      const stat = await fsp.lstat(workspaceRoot);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return null;
      const real = await fsp.realpath(workspaceRoot);
      if (real !== workspaceRoot) return null;
      return stat;
    } catch {
      return null;
    }
  }

  /**
   * Resolve workspace-relative segments safely, walking component by component.
   * Returns { ok:true, exists, target, stat } or { ok:false, status, error }.
   */
  async function resolveWorkspacePath(segments, { allowMissing = false } = {}) {
    if (badPath(segments)) {
      return { ok: false, status: 403, error: "invalid workspace path" };
    }
    const rootStat = await verifyRoot();
    if (!rootStat) return { ok: false, status: 500, error: "workspace root unavailable" };
    const root = workspaceRoot;
    const target = path.resolve(root, ...segments);
    if (target !== root && !target.startsWith(root + path.sep)) {
      return { ok: false, status: 403, error: "invalid workspace path" };
    }
    let cur = root;
    let stat = rootStat;
    for (const part of segments) {
      cur = path.join(cur, part);
      if (cur !== root && !cur.startsWith(root + path.sep)) {
        return { ok: false, status: 403, error: "invalid workspace path" };
      }
      const st = await lstatOrNull(cur);
      if (!st) {
        // Missing component: the rest of the path cannot exist either. With
        // allowMissing, the sanitized target is still lexically inside root.
        return { ok: true, exists: false, target, stat: null, missing: true };
      }
      if (st.isSymbolicLink()) {
        return { ok: false, status: 403, error: "symlinks are not supported in workspace" };
      }
      stat = st;
    }
    let real;
    try {
      real = await fsp.realpath(cur);
    } catch (err) {
      if (err && err.code === "ENOENT") {
        return { ok: true, exists: false, target, stat: null };
      }
      throw err;
    }
    if (real !== root && !real.startsWith(root + path.sep)) {
      return { ok: false, status: 403, error: "workspace path escapes root" };
    }
    return { ok: true, exists: true, target: cur, stat, real };
  }

  /** Create missing parent directories one level at a time, never following symlinks. */
  async function ensureParents(segments) {
    if (!(await verifyRoot())) return { ok: false, status: 500, error: "workspace root unavailable" };
    const root = workspaceRoot;
    let cur = root;
    for (const part of segments) {
      cur = path.join(cur, part);
      if (!cur.startsWith(root + path.sep)) {
        return { ok: false, status: 403, error: "invalid workspace path" };
      }
      let st = await lstatOrNull(cur);
      if (!st) {
        try {
          await fsp.mkdir(cur);
        } catch (err) {
          if (err?.code !== "EEXIST") {
            if (err?.code === "ENOENT" || err?.code === "ENOTDIR") {
              return { ok: false, status: 409, error: "parent collection does not exist" };
            }
            throw err;
          }
        }
        st = await lstatOrNull(cur);
        if (!st) return { ok: false, status: 409, error: "cannot create parent collection" };
      }
      if (st.isSymbolicLink()) {
        return { ok: false, status: 403, error: "symlinks are not supported in workspace" };
      }
      if (!st.isDirectory()) {
        return { ok: false, status: 409, error: "parent path component is not a directory" };
      }
    }
    return { ok: true };
  }

  async function readFileNoFollow(target) {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
    const handle = await fsp.open(target, flags);
    try {
      return await handle.readFile();
    } finally {
      await handle.close().catch(() => {});
    }
  }

  async function writeFileAtomic(target, body) {
    const tmp = siblingTempName(target, "tmp");
    const flags =
      fs.constants.O_WRONLY |
      fs.constants.O_CREAT |
      fs.constants.O_EXCL |
      (fs.constants.O_NOFOLLOW ?? 0);
    let handle;
    try {
      handle = await fsp.open(tmp, flags, 0o666);
      await handle.writeFile(body);
      await handle.close();
      handle = null;
      await fsp.rename(tmp, target);
    } catch (err) {
      if (handle) await handle.close().catch(() => {});
      await fsp.unlink(tmp).catch(() => {});
      throw err;
    }
  }

  /** True when target or anything below it is a symlink (never follows links). */
  async function containsSymlink(target) {
    let st;
    try {
      st = await fsp.lstat(target);
    } catch (err) {
      if (err?.code === "ENOENT") return false;
      throw err;
    }
    if (st.isSymbolicLink()) return true;
    if (!st.isDirectory()) return false;
    const entries = await fsp.readdir(target, { withFileTypes: true });
    for (const entry of entries) {
      const child = path.join(target, entry.name);
      if (entry.isSymbolicLink()) return true;
      const cst = await lstatOrNull(child);
      if (!cst) continue;
      if (cst.isSymbolicLink()) return true;
      if (cst.isDirectory() && (await containsSymlink(child))) return true;
    }
    return false;
  }

  async function restoreBackup(backup, destTarget) {
    if (!backup) return;
    try {
      await fsp.rename(backup, destTarget);
    } catch (err) {
      log?.error?.(`webdav workspace backup restore failed (${backup} -> ${destTarget}): ${err.message}`);
    }
  }

  async function cleanupPath(target) {
    if (!target) return;
    try {
      await fsp.rm(target, { recursive: true, force: true });
    } catch (err) {
      log?.warn?.(`webdav workspace cleanup failed (${target}): ${err.message}`);
    }
  }

  async function handlePropfind(res, relative, depth, lastModified) {
    const resolved = await resolveWorkspacePath(relative);
    if (!resolved.ok) return writeJson(res, resolved.status, { ok: false, error: resolved.error });
    if (!resolved.exists) return writeJson(res, 404, { ok: false, error: "workspace path not found" });
    const target = resolved.target;
    const stat = resolved.stat;
    const responses = [];
    const addResponse = (relSegments, st, hrefSegments) => {
      const isDir = st.isDirectory();
      responses.push(
        propResponseXml({
          href: encodeDavHref(hrefSegments, isDir),
          isDir,
          size: isDir ? undefined : st.size,
          lastModified: st.mtimeMs,
          etag: isDir ? undefined : `W/"${st.size}-${Math.round(st.mtimeMs)}"`,
          displayName: relSegments[relSegments.length - 1] || WORKSPACE_SEGMENT,
        }),
      );
    };
    const hrefSegments = [WORKSPACE_SEGMENT, ...relative];
    addResponse(relative, stat, hrefSegments);
    if (depth === 1 && stat.isDirectory()) {
      let entries = [];
      try {
        entries = await fsp.readdir(target, { withFileTypes: true });
      } catch (err) {
        return writeJson(res, 500, { ok: false, error: `cannot list workspace: ${err.message}` });
      }
      entries.sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const childTarget = path.join(target, entry.name);
        let childStat;
        try {
          childStat = await fsp.lstat(childTarget);
        } catch {
          continue;
        }
        if (childStat.isSymbolicLink()) continue;
        addResponse([...relative, entry.name], childStat, [WORKSPACE_SEGMENT, ...relative, entry.name]);
      }
    }
    res.writeHead(207, davHeaders({ "Content-Type": "application/xml; charset=utf-8" }));
    res.end(multistatusXml(responses));
  }

  async function handleGet(req, res, relative) {
    const resolved = await resolveWorkspacePath(relative);
    if (!resolved.ok) return writeJson(res, resolved.status, { ok: false, error: resolved.error });
    if (!resolved.exists) return writeJson(res, 404, { ok: false, error: "workspace path not found" });
    const target = resolved.target;
    const stat = resolved.stat;
    if (stat.isDirectory()) {
      const entries = await fsp.readdir(target, { withFileTypes: true });
      const text = entries
        .filter((entry) => !entry.isSymbolicLink())
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((entry) => `${entry.name}${entry.isDirectory() ? "/" : ""}`)
        .join("\n");
      const body = Buffer.from(text + (text ? "\n" : ""), "utf8");
      res.writeHead(200, davHeaders({
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Length": body.length,
      }));
      res.end(req.method === "HEAD" ? undefined : body);
      return;
    }
    let body;
    try {
      body = await readFileNoFollow(target);
    } catch (err) {
      if (err?.code === "ELOOP") {
        return writeJson(res, 403, { ok: false, error: "symlinks are not supported in workspace" });
      }
      throw err;
    }
    res.writeHead(200, davHeaders({
      "Content-Type": workspaceContentType(target),
      "Content-Length": body.length,
      ETag: `W/"${stat.size}-${Math.round(stat.mtimeMs)}"`,
    }));
    res.end(req.method === "HEAD" ? undefined : body);
  }

  async function handlePut(req, res, relative) {
    if (relative.length === 0) return writeJson(res, 405, { ok: false, error: "cannot PUT workspace root" });
    const resolved = await resolveWorkspacePath(relative, { allowMissing: true });
    if (!resolved.ok) return writeJson(res, resolved.status, { ok: false, error: resolved.error });
    if (resolved.exists && resolved.stat.isDirectory()) {
      return writeJson(res, 405, { ok: false, error: "a directory exists at that path" });
    }
    let body;
    try {
      body = await readBody(req, config.bodyLimitBytes);
    } catch (err) {
      if (err instanceof BodyTooLargeError) return writeJson(res, 413, { ok: false, error: err.message });
      throw err;
    }
    const parents = await ensureParents(relative.slice(0, -1));
    if (!parents.ok) return writeJson(res, parents.status, { ok: false, error: parents.error });
    const fresh = await resolveWorkspacePath(relative, { allowMissing: true });
    if (!fresh.ok) return writeJson(res, fresh.status, { ok: false, error: fresh.error });
    if (fresh.exists && fresh.stat.isDirectory()) {
      return writeJson(res, 405, { ok: false, error: "a directory exists at that path" });
    }
    await writeFileAtomic(fresh.target, body);
    res.writeHead(fresh.exists ? 204 : 201, davHeaders({ "Content-Length": "0" }));
    res.end();
  }

  async function handleDelete(req, res, relative) {
    if (relative.length === 0) {
      return writeJson(res, 403, { ok: false, error: "workspace folder itself is not deletable here" });
    }
    const resolved = await resolveWorkspacePath(relative);
    if (!resolved.ok) return writeJson(res, resolved.status, { ok: false, error: resolved.error });
    if (!resolved.exists) return writeJson(res, 404, { ok: false, error: "workspace path not found" });
    const target = resolved.target;
    if (resolved.stat.isDirectory()) {
      if (await containsSymlink(target)) {
        return writeJson(res, 403, { ok: false, error: "symlinks are not supported in workspace" });
      }
      await fsp.rm(target, { recursive: true, force: false });
    } else {
      await fsp.unlink(target);
    }
    res.writeHead(204, davHeaders());
    res.end();
  }

  async function handleMkcol(req, res, relative) {
    if (relative.length === 0) return writeJson(res, 405, { ok: false, error: "workspace folder already exists" });
    const resolved = await resolveWorkspacePath(relative, { allowMissing: true });
    if (!resolved.ok) return writeJson(res, resolved.status, { ok: false, error: resolved.error });
    if (resolved.exists) return writeJson(res, 405, { ok: false, error: "already exists" });
    const target = resolved.target;
    try {
      await fsp.mkdir(target, { recursive: false });
    } catch (err) {
      if (err.code === "EEXIST") {
        const st = await lstatOrNull(target);
        if (st?.isSymbolicLink()) {
          return writeJson(res, 403, { ok: false, error: "symlinks are not supported in workspace" });
        }
        return writeJson(res, 405, { ok: false, error: "already exists" });
      }
      if (err.code === "ENOENT" || err.code === "ENOTDIR") {
        return writeJson(res, 409, { ok: false, error: "parent collection does not exist" });
      }
      throw err;
    }
    res.writeHead(201, davHeaders({ "Content-Length": "0" }));
    res.end();
  }

  /** Commit a prepared temp path into dest, backing up an existing dest. */
  async function commitTemp(tempPath, destTarget, destExists) {
    const backup = destExists ? siblingTempName(destTarget, "bak") : null;
    if (backup) {
      try {
        await fsp.rename(destTarget, backup);
      } catch (err) {
        await cleanupPath(tempPath);
        throw err;
      }
    }
    try {
      await fsp.rename(tempPath, destTarget);
    } catch (err) {
      await cleanupPath(tempPath);
      await restoreBackup(backup, destTarget);
      throw err;
    }
    if (backup) await cleanupPath(backup);
  }

  async function handleMoveCopy(req, res, sourceRelative, destRelative, isMove) {
    if (sourceRelative.length === 0 || destRelative.length === 0) {
      return writeJson(res, 403, { ok: false, error: "cannot move/copy workspace root itself" });
    }
    const sourceResolved = await resolveWorkspacePath(sourceRelative);
    if (!sourceResolved.ok) {
      return writeJson(res, sourceResolved.status, { ok: false, error: sourceResolved.error });
    }
    if (!sourceResolved.exists) return writeJson(res, 404, { ok: false, error: "source not found" });
    const source = sourceResolved.target;
    const sourceStat = sourceResolved.stat;
    if (sourceStat.isDirectory() && (await containsSymlink(source))) {
      return writeJson(res, 403, { ok: false, error: "symlinks are not supported in workspace" });
    }
    const destResolved = await resolveWorkspacePath(destRelative, { allowMissing: true });
    if (!destResolved.ok) {
      return writeJson(res, destResolved.status, { ok: false, error: destResolved.error });
    }
    const dest = destResolved.target;
    if (dest === source) {
      return writeJson(res, 400, { ok: false, error: "source and destination are the same" });
    }
    if (sourceStat.isDirectory() && dest.startsWith(source + path.sep)) {
      return writeJson(res, 400, { ok: false, error: "cannot copy or move a directory into itself" });
    }
    const overwrite = String(req.headers.overwrite ?? "T").toUpperCase() !== "F";
    if (destResolved.exists && !overwrite) {
      return writeJson(res, 412, { ok: false, error: "destination exists" });
    }
    if (destResolved.exists && destResolved.stat.isDirectory() && (await containsSymlink(dest))) {
      return writeJson(res, 403, { ok: false, error: "symlinks are not supported in workspace" });
    }
    const parents = await ensureParents(destRelative.slice(0, -1));
    if (!parents.ok) return writeJson(res, parents.status, { ok: false, error: parents.error });
    const freshDest = await resolveWorkspacePath(destRelative, { allowMissing: true });
    if (!freshDest.ok) {
      return writeJson(res, freshDest.status, { ok: false, error: freshDest.error });
    }
    if (freshDest.exists && !overwrite) {
      return writeJson(res, 412, { ok: false, error: "destination exists" });
    }
    if (freshDest.exists && freshDest.stat.isDirectory() && (await containsSymlink(freshDest.target))) {
      return writeJson(res, 403, { ok: false, error: "symlinks are not supported in workspace" });
    }
    const destTarget = freshDest.target;
    if (destTarget === source) {
      return writeJson(res, 400, { ok: false, error: "source and destination are the same" });
    }
    if (sourceStat.isDirectory() && destTarget.startsWith(source + path.sep)) {
      return writeJson(res, 400, { ok: false, error: "cannot copy or move a directory into itself" });
    }
    const destExists = freshDest.exists;

    if (isMove) {
      const backup = destExists ? siblingTempName(destTarget, "bak") : null;
      if (backup) {
        try {
          await fsp.rename(destTarget, backup);
        } catch (err) {
          return writeJson(res, 500, { ok: false, error: `cannot stage existing destination: ${err.message}` });
        }
      }
      try {
        await fsp.rename(source, destTarget);
      } catch (err) {
        if (err?.code === "EXDEV") {
          const tmp = siblingTempName(destTarget, "tmp");
          try {
            await fsp.cp(source, tmp, { recursive: true, dereference: false, force: false, errorOnExist: true });
            await fsp.rename(tmp, destTarget);
          } catch (copyErr) {
            await cleanupPath(tmp);
            await restoreBackup(backup, destTarget);
            throw copyErr;
          }
          try {
            await fsp.rm(source, { recursive: true, force: false });
          } catch (rmErr) {
            // Restore the old destination and remove the staged copy on failure.
            await cleanupPath(destTarget);
            await restoreBackup(backup, destTarget);
            throw rmErr;
          }
        } else {
          await restoreBackup(backup, destTarget);
          throw err;
        }
      }
      if (backup) await cleanupPath(backup);
    } else {
      const tmp = siblingTempName(destTarget, "tmp");
      try {
        await fsp.cp(source, tmp, { recursive: true, dereference: false, force: false, errorOnExist: true });
      } catch (err) {
        await cleanupPath(tmp);
        throw err;
      }
      await commitTemp(tmp, destTarget, destExists);
    }
    res.writeHead(destExists ? 204 : 201, davHeaders({ "Content-Length": "0" }));
    res.end();
  }

  return {
    workspaceRoot,
    handlePropfind,
    handleGet,
    handlePut,
    handleDelete,
    handleMkcol,
    handleMoveCopy,
  };
}
