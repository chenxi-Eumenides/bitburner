/**
 * Optional WebDAV view (/dav/) of the game's per-server file namespaces and
 * the host workspace directory (/dav/workspace/).
 *
 * Enable with BITBURNER_FILE_SERVER=1 (same gateway port).
 *   /dav/                 read-only root (rooted servers + workspace/)
 *   /dav/home/            writable, 1:1 with home server game files
 *   /dav/<hostname>/      writable once server.hasAdminRights is true
 *   /dav/workspace/       writable host directory (symlinks rejected)
 *
 * This module owns routing, HTTP/auth, LOCK/UNLOCK and error mapping. The game
 * virtual file tree lives in game-tree.mjs; host directory operations live in
 * workspace.mjs; XML/path helpers live in shared.mjs.
 */
import { randomUUID } from "node:crypto";
import {
  CommandError,
  EngineUnavailableError,
  readBody,
  writeJson,
} from "../util.mjs";
import { isFileAuthorized } from "../file-auth.mjs";
import { createGameBackend } from "./game-tree.mjs";
import { createWorkspaceBackend } from "./workspace.mjs";
import {
  WORKSPACE_SEGMENT,
  davHeaders,
  encodeDavHref,
  encodeDestination,
  escapeXml,
  multistatusXml,
  parseDavPath,
  propResponseXml,
} from "./shared.mjs";

const ALLOW_METHODS =
  "OPTIONS, PROPFIND, GET, HEAD, PUT, POST, DELETE, MKCOL, MOVE, COPY, PROPPATCH, LOCK, UNLOCK";

const DEFAULT_LOCK_TTL_SECONDS = 3600;
const MAX_LOCK_TTL_SECONDS = 86_400;

function parseLockTimeoutSeconds(header) {
  if (typeof header === "string") {
    for (const rawPart of header.split(",")) {
      const match = /^Second-(\d+)$/i.exec(rawPart.trim());
      if (!match) continue;
      const seconds = Number(match[1]);
      if (Number.isFinite(seconds) && seconds > 0) {
        return Math.min(Math.max(Math.floor(seconds), 1), MAX_LOCK_TTL_SECONDS);
      }
    }
  }
  return DEFAULT_LOCK_TTL_SECONDS;
}

export function createWebdavHandler({ engine, config, log }) {
  const token = typeof config.fileServerToken === "string" ? config.fileServerToken : "";
  const game = createGameBackend({ engine, config, log });
  const workspace = createWorkspaceBackend({ config, log });
  /** key -> { token, expiresAt }; locks are in-memory only and never enforced. */
  const locks = new Map();

  function cleanupLocks(now = Date.now()) {
    for (const [key, lock] of locks) {
      if (!lock || typeof lock.expiresAt !== "number" || lock.expiresAt <= now) {
        locks.delete(key);
      }
    }
  }

  async function handlePropfind(req, res, segments) {
    const snap = await game.getSnapshotData();
    const snapshot = snap.snapshot;
    const depthValue = String(req.headers.depth ?? "1").toLowerCase();
    const depth = depthValue === "0" ? 0 : 1;
    const lastModified = snapshot?.serverTime ?? Date.now();

    if (segments[0] === WORKSPACE_SEGMENT) {
      return workspace.handlePropfind(res, segments.slice(1), depth, lastModified);
    }

    if (segments.length === 0) {
      const rooted = game.rootedNames(snapshot);
      const responses = [
        propResponseXml({
          href: "/dav/",
          isDir: true,
          lastModified,
          displayName: "bitburner",
        }),
      ];
      if (depth === 1) {
        for (const serverName of rooted) {
          responses.push(
            propResponseXml({
              href: encodeDavHref([serverName], true),
              isDir: true,
              lastModified,
              displayName: serverName,
            }),
          );
        }
        responses.push(
          propResponseXml({
            href: "/dav/workspace/",
            isDir: true,
            lastModified,
            displayName: WORKSPACE_SEGMENT,
          }),
        );
      }
      res.writeHead(207, davHeaders({ "Content-Type": "application/xml; charset=utf-8" }));
      res.end(multistatusXml(responses));
      return;
    }

    return game.handlePropfind(req, res, segments, snap);
  }

  async function handleGet(req, res, segments) {
    if (segments.length === 0) {
      const snap = await game.getSnapshotData();
      const names = [...game.rootedNames(snap.snapshot), WORKSPACE_SEGMENT];
      res.writeHead(200, davHeaders({ "Content-Type": "text/plain; charset=utf-8" }));
      res.end(names.map((name) => `${name}/`).join("\n") + "\n");
      return;
    }
    if (segments[0] === WORKSPACE_SEGMENT) {
      return workspace.handleGet(req, res, segments.slice(1));
    }
    return game.handleGet(req, res, segments);
  }

  async function handlePut(req, res, segments) {
    if (segments[0] === WORKSPACE_SEGMENT) {
      return workspace.handlePut(req, res, segments.slice(1));
    }
    return game.handlePut(req, res, segments);
  }

  async function handleDelete(req, res, segments) {
    if (segments[0] === WORKSPACE_SEGMENT) {
      return workspace.handleDelete(req, res, segments.slice(1));
    }
    return game.handleDelete(req, res, segments);
  }

  async function handleMkcol(req, res, segments) {
    if (segments[0] === WORKSPACE_SEGMENT) {
      return workspace.handleMkcol(req, res, segments.slice(1));
    }
    return game.handleMkcol(req, res, segments);
  }

  async function handleMoveCopy(req, res, segments, isMove) {
    const destParsed = encodeDestination(req.headers.destination);
    if (!destParsed) {
      return writeJson(res, 400, {
        ok: false,
        error: "Destination header must point inside /dav/<server>/<path>",
      });
    }
    if (!destParsed.ok) return writeJson(res, 400, { ok: false, error: destParsed.error });
    const destSegments = destParsed.segments;
    const sourceIsWorkspace = segments[0] === WORKSPACE_SEGMENT;
    const destIsWorkspace = destSegments[0] === WORKSPACE_SEGMENT;
    if (sourceIsWorkspace || destIsWorkspace) {
      if (!sourceIsWorkspace || !destIsWorkspace) {
        return writeJson(res, 403, {
          ok: false,
          error: "cross move/copy between workspace and game servers is not supported",
        });
      }
      return workspace.handleMoveCopy(
        req,
        res,
        segments.slice(1),
        destSegments.slice(1),
        isMove,
      );
    }
    return game.handleMoveCopy(req, res, segments, destSegments, isMove);
  }

  async function handleProppatch(req, res) {
    // Properties are not persisted; acknowledge each requested property.
    let body = "";
    try {
      const buf = await readBody(req, 64 * 1024);
      body = buf.toString("utf8");
    } catch {
      /* ignore body parse issues */
    }
    const names = [...body.matchAll(/<[^:>]+:([A-Za-z0-9_-]+)[^>]*>/g)]
      .map((m) => m[1])
      .filter((name) => !["propertyupdate", "set", "remove", "prop"].includes(name));
    const uniqueNames = [...new Set(names)];
    const inner = uniqueNames.length
      ? uniqueNames.map((name) => `<d:${name}/>`).join("")
      : "";
    const xml =
      '<?xml version="1.0" encoding="utf-8"?>' +
      '<d:multistatus xmlns:d="DAV:"><d:response><d:href></d:href><d:propstat><d:prop>' +
      inner +
      "</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>";
    res.writeHead(207, davHeaders({ "Content-Type": "application/xml; charset=utf-8" }));
    res.end(xml);
  }

  async function handleLock(req, res, segments) {
    cleanupLocks();
    const lockToken = `opaquelocktoken:${randomUUID()}`;
    const key = `/${segments.join("/")}`;
    const ttlSeconds = parseLockTimeoutSeconds(req.headers.timeout);
    locks.set(key, { token: lockToken, expiresAt: Date.now() + ttlSeconds * 1000 });
    const xml =
      '<?xml version="1.0" encoding="utf-8"?>' +
      '<d:prop xmlns:d="DAV:"><d:lockdiscovery><d:activelock>' +
      "<d:locktype><d:write/></d:locktype>" +
      "<d:lockscope><d:exclusive/></d:lockscope>" +
      "<d:depth>infinity</d:depth>" +
      "<d:owner><d:href>bitburner</d:href></d:owner>" +
      `<d:timeout>Second-${ttlSeconds}</d:timeout>` +
      `<d:locktoken><d:href>${lockToken}</d:href></d:locktoken>` +
      `<d:lockroot><d:href>${escapeXml(encodeDavHref(segments, false))}</d:href></d:lockroot>` +
      "</d:activelock></d:lockdiscovery></d:prop>";
    res.writeHead(200, davHeaders({
      "Content-Type": "application/xml; charset=utf-8",
      "Lock-Token": `<${lockToken}>`,
    }));
    res.end(xml);
  }

  function handleUnlock(req, res, segments) {
    cleanupLocks();
    locks.delete(`/${segments.join("/")}`);
    res.writeHead(204, davHeaders());
    res.end();
  }

  return async function handleDavRequest(req, res, pathname) {
    try {
      cleanupLocks();
      if (!isFileAuthorized(req, token)) {
        res.writeHead(401, davHeaders({
          "WWW-Authenticate": 'Basic realm="Bitburner WebDAV"',
          "Content-Type": "text/plain; charset=utf-8",
        }));
        res.end("authentication required\n");
        return;
      }
      const parsed = parseDavPath(pathname);
      if (!parsed.ok) return writeJson(res, 400, { ok: false, error: parsed.error });
      const segments = parsed.segments;
      const method = String(req.method ?? "GET").toUpperCase();

      if (method === "OPTIONS") {
        res.writeHead(200, davHeaders({ Allow: ALLOW_METHODS }));
        res.end();
        return;
      }
      if (method === "PROPFIND") return await handlePropfind(req, res, segments);
      if (method === "GET" || method === "HEAD") return await handleGet(req, res, segments);
      if (method === "PUT" || method === "POST") return await handlePut(req, res, segments);
      if (method === "DELETE") return await handleDelete(req, res, segments);
      if (method === "MKCOL") return await handleMkcol(req, res, segments);
      if (method === "MOVE") return await handleMoveCopy(req, res, segments, true);
      if (method === "COPY") return await handleMoveCopy(req, res, segments, false);
      if (method === "PROPPATCH") return await handleProppatch(req, res);
      if (method === "LOCK") return await handleLock(req, res, segments);
      if (method === "UNLOCK") return handleUnlock(req, res, segments);
      res.writeHead(405, davHeaders({ Allow: ALLOW_METHODS }));
      res.end();
    } catch (err) {
      if (err instanceof CommandError) return writeJson(res, 400, { ok: false, error: err.message });
      if (err instanceof EngineUnavailableError) return writeJson(res, 503, { ok: false, error: err.message });
      log?.error?.(`webdav error: ${err?.stack || err}`);
      if (!res.headersSent) {
        writeJson(res, 500, { ok: false, error: err?.message ?? String(err) });
      } else {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
    }
  };
}
