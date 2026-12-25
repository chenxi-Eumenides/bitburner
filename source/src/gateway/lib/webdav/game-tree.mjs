/**
 * Game virtual file tree backend for WebDAV: reads come from the engine
 * snapshot; writes/deletes go through the engine FIFO command queue
 * (file.write / file.delete). Game has no real empty directories, so MKCOL
 * creates an ephemeral directory that only exists in this process.
 */
import { randomUUID } from "node:crypto";
import {
  BodyTooLargeError,
  CommandError,
  readBody,
  writeJson,
} from "../util.mjs";
import {
  getServerData,
  listServerFiles,
  readFileFromSnapshot,
} from "../file-server.mjs";
import {
  davHeaders,
  encodeDavHref,
  isSafeGamePath,
  multistatusXml,
  propResponseXml,
  safeGameFilePath,
  splitGameFilePath,
} from "./shared.mjs";

export function rootedServerNames(snapshot) {
  const servers = snapshot?.modules?.servers;
  if (!servers || typeof servers !== "object") return [];
  const names = [];
  for (const [key, raw] of Object.entries(servers)) {
    const data = raw?.data ?? raw;
    if (!data || typeof data !== "object") continue;
    if (typeof data.hostname !== "string" || data.hostname !== key) continue;
    // darkweb is a special hidden service with adminRights in the base game;
    // it is not a user script workspace and must not show up as a mount folder.
    if (data.hostname === "darkweb") continue;
    if (data.hasAdminRights === true) names.push(data.hostname);
  }
  // home first, otherwise stable alphabetical order
  names.sort((a, b) => {
    if (a === "home") return -1;
    if (b === "home") return 1;
    return a.localeCompare(b);
  });
  return names;
}

function serverTree(snapshot, serverName, ephemeralDirs) {
  const serverData = getServerData(snapshot, serverName);
  if (!serverData) return null;
  const files = new Map(); // game path -> {size, kind, path}
  const dirs = new Set();
  const addDirChain = (parts) => {
    for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  };
  for (const file of listServerFiles(serverData)) {
    const parts = splitGameFilePath(file.path);
    if (parts.length === 0) continue;
    files.set(parts.join("/"), file);
    addDirChain(parts.slice(0, -1));
  }
  const serverEphemeral = ephemeralDirs.get(serverName);
  if (serverEphemeral) {
    for (const dirPath of serverEphemeral) {
      const parts = splitGameFilePath(dirPath);
      addDirChain(parts);
    }
  }
  return { files, dirs };
}

function resolveTreePath(tree, segments) {
  // segments inside a server folder (empty = server root)
  const dirKey = segments.join("/");
  if (segments.length === 0 || tree.dirs.has(dirKey)) {
    return { type: "dir", segments };
  }
  const file = tree.files.get(dirKey);
  if (file) return { type: "file", segments, file };
  return null;
}

function listChildren(tree, parentParts) {
  const parentKey = parentParts.join("/");
  const children = new Map(); // name -> {isDir, pathParts}
  const depth = parentParts.length;
  const addCandidate = (fullPath, isFile) => {
    const parts = splitGameFilePath(fullPath);
    if (parts.length <= depth) return;
    if (parts.slice(0, depth).join("/") !== parentKey) return;
    const name = parts[depth];
    const pathParts = parts.slice(0, depth + 1);
    if (parts.length === depth + 1) {
      children.set(name, { isDir: !isFile, pathParts });
    } else if (!children.has(name)) {
      children.set(name, { isDir: true, pathParts });
    }
  };
  for (const filePath of tree.files.keys()) addCandidate(filePath, true);
  for (const dirPath of tree.dirs) addCandidate(dirPath, false);
  return [...children.entries()]
    .sort(([a, va], [b, vb]) => {
      if (va.isDir !== vb.isDir) return va.isDir ? -1 : 1;
      return a.localeCompare(b);
    })
    .map(([name, info]) => ({ name, ...info }));
}

export function createGameBackend({ engine, config, log }) {
  /** Ephemeral empty dirs (game has no empty dirs): server -> Set<dirPath>. */
  const ephemeralDirs = new Map();

  async function getSnapshotData() {
    const res = await engine.request("getSnapshot");
    return {
      snapshot: res?.snapshot ?? res,
      version: res?.version ?? res?.snapshot?.version ?? engine.version,
      session: res?.session ?? engine.session,
    };
  }

  async function sendCommand(type, payload) {
    const result = await engine.request("command", {
      cmdId: `dav-${randomUUID().slice(0, 8)}`,
      type,
      payload,
    });
    if (result?.ok === false) throw new CommandError(result.error ?? `${type} failed`);
    return result;
  }

  function isRooted(snapshot, serverName) {
    const data = getServerData(snapshot, serverName);
    return !!data && data.hasAdminRights === true;
  }

  function clearEphemeralTree(serverName, key) {
    const eph = ephemeralDirs.get(serverName);
    if (!eph) return;
    if (!key) {
      ephemeralDirs.delete(serverName);
      return;
    }
    for (const dir of [...eph]) {
      if (dir === key || dir.startsWith(key + "/")) eph.delete(dir);
    }
    if (eph.size === 0) ephemeralDirs.delete(serverName);
  }

  async function handlePropfind(req, res, segments, snap) {
    const snapshot = snap.snapshot;
    const version = snap.version;
    const depthValue = String(req.headers.depth ?? "1").toLowerCase();
    const depth = depthValue === "0" ? 0 : 1;
    const lastModified = snapshot?.serverTime ?? Date.now();
    const serverName = segments[0];
    if (!rootedServerNames(snapshot).includes(serverName)) {
      return writeJson(res, 404, { ok: false, error: `server folder not available: ${serverName}` });
    }
    const tree = serverTree(snapshot, serverName, ephemeralDirs);
    if (!tree) return writeJson(res, 404, { ok: false, error: `server folder not available: ${serverName}` });
    const relative = segments.slice(1);
    const resolved = resolveTreePath(tree, relative);
    if (!resolved) return writeJson(res, 404, { ok: false, error: "path not found" });
    const hrefSegments = [serverName, ...relative];
    const responses = [];
    if (resolved.type === "file") {
      const file = resolved.file;
      responses.push(
        propResponseXml({
          href: encodeDavHref(hrefSegments, false),
          isDir: false,
          size: file.size,
          lastModified,
          etag: `W/"${version}-${file.size}-${encodeURIComponent(file.path)}"`,
          displayName: file.path.split("/").pop() ?? file.path,
        }),
      );
    } else {
      responses.push(
        propResponseXml({
          href: encodeDavHref(hrefSegments, true),
          isDir: true,
          lastModified,
          displayName: hrefSegments[hrefSegments.length - 1] ?? serverName,
        }),
      );
      if (depth === 1) {
        for (const child of listChildren(tree, relative)) {
          const childSegments = [...hrefSegments, child.name];
          if (child.isDir) {
            responses.push(
              propResponseXml({
                href: encodeDavHref(childSegments, true),
                isDir: true,
                lastModified,
                displayName: child.name,
              }),
            );
          } else {
            const filePath = [...relative, child.name].join("/");
            const file = tree.files.get(filePath);
            if (file) {
              responses.push(
                propResponseXml({
                  href: encodeDavHref(childSegments, false),
                  isDir: false,
                  size: file.size,
                  lastModified,
                  etag: `W/"${version}-${file.size}-${encodeURIComponent(file.path)}"`,
                  displayName: child.name,
                }),
              );
            }
          }
        }
      }
    }
    res.writeHead(207, davHeaders({ "Content-Type": "application/xml; charset=utf-8" }));
    res.end(multistatusXml(responses));
  }

  async function handleGet(req, res, segments) {
    const snap = await getSnapshotData();
    const snapshot = snap.snapshot;
    const serverName = segments[0];
    if (!isRooted(snapshot, serverName)) {
      return writeJson(res, 404, { ok: false, error: `server folder not available: ${serverName}` });
    }
    const tree = serverTree(snapshot, serverName, ephemeralDirs);
    const relative = segments.slice(1);
    const resolved = tree ? resolveTreePath(tree, relative) : null;
    if (!resolved) return writeJson(res, 404, { ok: false, error: "path not found" });
    if (resolved.type === "dir") {
      const children = listChildren(tree, relative);
      res.writeHead(200, davHeaders({ "Content-Type": "text/plain; charset=utf-8" }));
      res.end(children.map((child) => `${child.name}${child.isDir ? "/" : ""}`).join("\n") + (children.length ? "\n" : ""));
      return;
    }
    const filePath = safeGameFilePath(relative);
    if (!filePath) return writeJson(res, 400, { ok: false, error: "invalid file path" });
    const content = readFileFromSnapshot(snapshot, serverName, filePath);
    if (content === null) return writeJson(res, 404, { ok: false, error: "file not found" });
    const body = Buffer.from(content, "utf8");
    res.writeHead(200, davHeaders({
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Length": body.length,
      "X-Bitburner-Server": serverName,
      "X-Bitburner-File": encodeURIComponent(filePath),
      "X-Bitburner-Version": String(snap.version),
    }));
    res.end(req.method === "HEAD" ? undefined : body);
  }

  async function handlePut(req, res, segments) {
    if (segments.length < 2) {
      return writeJson(res, 403, { ok: false, error: "DAV root and server folders are read-only" });
    }
    const snap = await getSnapshotData();
    const serverName = segments[0];
    if (!isRooted(snap.snapshot, serverName)) {
      return writeJson(res, 404, { ok: false, error: `server folder not available: ${serverName}` });
    }
    const relative = segments.slice(1);
    let body;
    try {
      body = await readBody(req, config.bodyLimitBytes);
    } catch (err) {
      if (err instanceof BodyTooLargeError) return writeJson(res, 413, { ok: false, error: err.message });
      throw err;
    }
    const filePath = safeGameFilePath(relative);
    if (!filePath) return writeJson(res, 400, { ok: false, error: "invalid file path" });
    const result = await sendCommand("file.write", {
      hostname: serverName,
      filename: filePath,
      content: body.toString("utf8"),
    });
    // Remove ephemeral empty dirs along this path (files imply dirs now).
    const eph = ephemeralDirs.get(serverName);
    if (eph) {
      const parts = relative;
      for (let i = 1; i <= parts.length; i++) eph.delete(parts.slice(0, i).join("/"));
      if (eph.size === 0) ephemeralDirs.delete(serverName);
    }
    const overwritten = result?.result?.overwritten === true;
    res.writeHead(overwritten ? 204 : 201, davHeaders({
      ETag: `W/"${result?.version ?? snap.version}-${body.length}"`,
      "X-Bitburner-Version": String(result?.version ?? snap.version),
    }));
    res.end();
  }

  async function handleDelete(req, res, segments) {
    if (segments.length < 2) {
      return writeJson(res, 403, { ok: false, error: "DAV root and server folders are read-only" });
    }
    const snap = await getSnapshotData();
    const serverName = segments[0];
    if (!isRooted(snap.snapshot, serverName)) {
      return writeJson(res, 404, { ok: false, error: `server folder not available: ${serverName}` });
    }
    const relative = segments.slice(1);
    const key = safeGameFilePath(relative);
    if (!key) return writeJson(res, 400, { ok: false, error: "invalid file path" });
    const tree = serverTree(snap.snapshot, serverName, ephemeralDirs);
    const resolved = tree ? resolveTreePath(tree, relative) : null;
    if (!resolved) return writeJson(res, 404, { ok: false, error: "path not found" });
    if (resolved.type === "file") {
      await sendCommand("file.delete", { hostname: serverName, filename: key });
    } else {
      const matches = [...tree.files.keys()].filter(
        (filePath) => filePath === key || filePath.startsWith(key + "/"),
      );
      for (const filePath of matches) {
        await sendCommand("file.delete", { hostname: serverName, filename: filePath });
      }
      clearEphemeralTree(serverName, key);
    }
    res.writeHead(204, davHeaders());
    res.end();
  }

  async function handleMkcol(req, res, segments) {
    if (segments.length < 2) {
      return writeJson(res, 403, { ok: false, error: "DAV root and server folders are read-only" });
    }
    const snap = await getSnapshotData();
    const serverName = segments[0];
    if (!isRooted(snap.snapshot, serverName)) {
      return writeJson(res, 404, { ok: false, error: `server folder not available: ${serverName}` });
    }
    const tree = serverTree(snap.snapshot, serverName, ephemeralDirs);
    if (!tree) return writeJson(res, 404, { ok: false, error: "server not available" });
    const relative = segments.slice(1);
    const key = safeGameFilePath(relative);
    if (!key) return writeJson(res, 400, { ok: false, error: "invalid directory path" });
    if (tree.files.has(key)) return writeJson(res, 405, { ok: false, error: "a file exists at that path" });
    if (!tree.dirs.has(key)) {
      let set = ephemeralDirs.get(serverName);
      if (!set) {
        set = new Set();
        ephemeralDirs.set(serverName, set);
      }
      // Include ancestors so listings show them.
      for (let i = 1; i <= relative.length; i++) set.add(relative.slice(0, i).join("/"));
    }
    res.writeHead(201, davHeaders({ "Content-Length": "0" }));
    res.end();
  }

  async function rollbackWrittenTargets(destServer, written) {
    for (const item of [...written].reverse()) {
      try {
        if (item.previous === null) {
          await sendCommand("file.delete", { hostname: destServer, filename: item.destPath });
        } else {
          await sendCommand("file.write", {
            hostname: destServer,
            filename: item.destPath,
            content: item.previous,
          });
        }
      } catch (err) {
        log?.warn?.(`webdav rollback failed for ${destServer}:${item.destPath}: ${err.message}`);
      }
    }
  }

  async function handleMoveCopy(req, res, segments, destSegments, isMove) {
    if (segments.length < 2) {
      return writeJson(res, 403, { ok: false, error: "DAV root and server folders are read-only" });
    }
    if (destSegments.length < 2) {
      return writeJson(res, 400, { ok: false, error: "Destination header must point inside /dav/<server>/<path>" });
    }
    const snap = await getSnapshotData();
    const sourceServer = segments[0];
    const destServer = destSegments[0];
    if (!isRooted(snap.snapshot, sourceServer)) {
      return writeJson(res, 404, { ok: false, error: `server folder not available: ${sourceServer}` });
    }
    if (!isRooted(snap.snapshot, destServer)) {
      return writeJson(res, 404, { ok: false, error: `server folder not available: ${destServer}` });
    }
    const sourceTree = serverTree(snap.snapshot, sourceServer, ephemeralDirs);
    const sourceRelative = segments.slice(1);
    const resolved = sourceTree ? resolveTreePath(sourceTree, sourceRelative) : null;
    if (!resolved) return writeJson(res, 404, { ok: false, error: "source not found" });
    const destTree = serverTree(snap.snapshot, destServer, ephemeralDirs);
    const destRelative = destSegments.slice(1);
    const srcKey = safeGameFilePath(sourceRelative);
    const destKey = safeGameFilePath(destRelative);
    if (!srcKey || !destKey || !isSafeGamePath(srcKey) || !isSafeGamePath(destKey)) {
      return writeJson(res, 400, { ok: false, error: "invalid source or destination path" });
    }
    // MOVE/COPY cannot target itself or a descendant of a source directory.
    if (sourceServer === destServer) {
      if (srcKey === destKey) {
        return writeJson(res, 400, { ok: false, error: "source and destination are the same" });
      }
      if (resolved.type === "dir" && destKey.startsWith(srcKey + "/")) {
        return writeJson(res, 400, { ok: false, error: "cannot copy or move a directory into itself" });
      }
    }
    // Destination ancestors must not be files.
    if (destTree) {
      const destParts = destKey.split("/");
      for (let i = 1; i < destParts.length; i++) {
        if (destTree.files.has(destParts.slice(0, i).join("/"))) {
          return writeJson(res, 409, { ok: false, error: "destination parent is a file" });
        }
      }
    }
    const overwrite = String(req.headers.overwrite ?? "T").toUpperCase() !== "F";
    const destExists = !!destTree && (destTree.files.has(destKey) || destTree.dirs.has(destKey));
    if (destExists && !overwrite) return writeJson(res, 412, { ok: false, error: "destination exists" });

    // Pre-check every source file and destination path before writing anything.
    const filesToCopy = [];
    if (resolved.type === "file") {
      const content = readFileFromSnapshot(snap.snapshot, sourceServer, srcKey);
      if (content === null) {
        return writeJson(res, 404, { ok: false, error: `source file not readable: ${srcKey}` });
      }
      if (!isSafeGamePath(destKey)) return writeJson(res, 400, { ok: false, error: "invalid destination path" });
      filesToCopy.push({
        sourcePath: srcKey,
        content,
        destPath: destKey,
        previous: destTree ? readFileFromSnapshot(snap.snapshot, destServer, destKey) : null,
      });
    } else {
      const sourcePaths = [...sourceTree.files.keys()]
        .filter((filePath) => filePath === srcKey || filePath.startsWith(srcKey + "/"))
        .sort((a, b) => a.localeCompare(b));
      for (const filePath of sourcePaths) {
        const relativeSuffix = filePath === srcKey ? "" : filePath.slice(srcKey.length + 1);
        const content = readFileFromSnapshot(snap.snapshot, sourceServer, filePath);
        if (content === null) {
          return writeJson(res, 404, { ok: false, error: `source file not readable: ${filePath}` });
        }
        const destPath = relativeSuffix ? `${destKey}/${relativeSuffix}` : destKey;
        if (!isSafeGamePath(destPath)) {
          return writeJson(res, 400, { ok: false, error: "invalid destination path" });
        }
        filesToCopy.push({
          sourcePath: filePath,
          content,
          destPath,
          previous: destTree ? readFileFromSnapshot(snap.snapshot, destServer, destPath) : null,
        });
      }
      if (filesToCopy.length === 0) {
        return writeJson(res, 404, { ok: false, error: "source directory is empty" });
      }
    }

    // Write every destination file first; roll back on failure.
    const written = [];
    try {
      for (const item of filesToCopy) {
        await sendCommand("file.write", {
          hostname: destServer,
          filename: item.destPath,
          content: item.content,
        });
        written.push(item);
      }
    } catch (err) {
      await rollbackWrittenTargets(destServer, written);
      throw err;
    }

    if (isMove) {
      const deleted = [];
      try {
        for (const item of filesToCopy) {
          await sendCommand("file.delete", { hostname: sourceServer, filename: item.sourcePath });
          deleted.push(item);
        }
      } catch (err) {
        // Restore deleted source files, then roll back destination writes.
        for (const item of [...deleted].reverse()) {
          try {
            await sendCommand("file.write", {
              hostname: sourceServer,
              filename: item.sourcePath,
              content: item.content,
            });
          } catch (restoreErr) {
            log?.warn?.(
              `webdav source restore failed for ${sourceServer}:${item.sourcePath}: ${restoreErr.message}`,
            );
          }
        }
        await rollbackWrittenTargets(destServer, written);
        throw err;
      }
      clearEphemeralTree(sourceServer, srcKey);
    }
    res.writeHead(destExists ? 204 : 201, davHeaders({ "X-Bitburner-Moved": isMove ? "1" : "0" }));
    res.end();
  }

  return {
    ephemeralDirs,
    getSnapshotData,
    sendCommand,
    rootedNames: rootedServerNames,
    handlePropfind,
    handleGet,
    handlePut,
    handleDelete,
    handleMkcol,
    handleMoveCopy,
  };
}
