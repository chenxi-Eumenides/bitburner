/**
 * Shared WebDAV helpers: constants, path parsing/encoding, XML/DTO builders
 * and game-path validation used by both the game tree and workspace backends.
 */
import { URL } from "node:url";
import { corsHeaders } from "../util.mjs";

export const DAV_PREFIX = "/dav";
export const WORKSPACE_SEGMENT = "workspace";

export function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Parse /dav[/...] into decoded path segments. */
export function parseDavPath(pathname) {
  let raw = pathname === DAV_PREFIX || pathname.startsWith(DAV_PREFIX + "/")
    ? pathname.slice(DAV_PREFIX.length)
    : pathname;
  if (raw === "" || raw === "/") return { ok: true, segments: [] };
  raw = raw.replace(/^\/+/, "");
  if (raw.endsWith("/")) raw = raw.replace(/\/+$/, "");
  if (raw === "") return { ok: true, segments: [] };
  try {
    const segments = raw.split("/").map((part) => decodeURIComponent(part));
    if (
      segments.some(
        (part) =>
          part === "" ||
          part === "." ||
          part === ".." ||
          part.includes("/") ||
          part.includes("\0"),
      )
    ) {
      return { ok: false, error: "invalid DAV path" };
    }
    return { ok: true, segments };
  } catch {
    return { ok: false, error: "invalid URL encoding in DAV path" };
  }
}

export function encodeDavHref(segments, isDir) {
  const encoded = segments.map((part) => encodeURIComponent(part)).join("/");
  return `${DAV_PREFIX}/${encoded}${isDir && segments.length > 0 ? "/" : ""}`;
}

/** Parse a Destination header into DAV segments, or null when malformed/outside /dav. */
export function encodeDestination(headerValue) {
  if (typeof headerValue !== "string" || headerValue.length === 0) return null;
  let pathname;
  try {
    pathname = new URL(headerValue, "http://localhost").pathname;
  } catch {
    return null;
  }
  if (pathname !== DAV_PREFIX && !pathname.startsWith(DAV_PREFIX + "/")) return null;
  return parseDavPath(pathname);
}

/** Join validated game path segments; returns null when any segment is unsafe. */
export function safeGameFilePath(segments) {
  if (!Array.isArray(segments) || segments.length === 0) return null;
  const parts = [];
  for (const part of segments) {
    if (
      typeof part !== "string" ||
      part === "" ||
      part === "." ||
      part === ".." ||
      part.includes("/") ||
      part.includes("\0")
    ) {
      return null;
    }
    parts.push(part);
  }
  return parts.join("/");
}

export function splitGameFilePath(filePath) {
  return String(filePath)
    .replace(/^\/+/, "")
    .split("/")
    .filter((part) => part.length > 0);
}

/** Validate a normalized in-game file path string (no leading slash, no dot segments). */
export function isSafeGamePath(filePath) {
  if (typeof filePath !== "string" || filePath.length === 0) return false;
  const parts = splitGameFilePath(filePath);
  if (parts.length === 0 || parts.join("/") !== filePath) return false;
  return parts.every((part) => part !== "." && part !== ".." && !part.includes("\0"));
}

export function propResponseXml({ href, isDir, size, lastModified, etag, displayName }) {
  const props = [];
  props.push(`<d:displayname>${escapeXml(displayName)}</d:displayname>`);
  if (isDir) {
    props.push("<d:resourcetype><d:collection/></d:resourcetype>");
  } else {
    props.push("<d:resourcetype/>");
    props.push(`<d:getcontentlength>${size ?? 0}</d:getcontentlength>`);
    props.push("<d:getcontenttype>text/plain; charset=utf-8</d:getcontenttype>");
    if (etag) props.push(`<d:getetag>${escapeXml(etag)}</d:getetag>`);
  }
  props.push(`<d:getlastmodified>${new Date(lastModified ?? Date.now()).toUTCString()}</d:getlastmodified>`);
  return (
    "<d:response>" +
    `<d:href>${escapeXml(href)}</d:href>` +
    "<d:propstat><d:prop>" +
    props.join("") +
    "</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>" +
    "</d:response>"
  );
}

export function multistatusXml(responses) {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<d:multistatus xmlns:d="DAV:">' +
    responses.join("") +
    "</d:multistatus>"
  );
}

export function davHeaders(extra = {}) {
  return {
    ...corsHeaders(),
    DAV: "1, 2",
    "MS-Author-Via": "DAV",
    "Cache-Control": "no-cache",
    ...extra,
  };
}
