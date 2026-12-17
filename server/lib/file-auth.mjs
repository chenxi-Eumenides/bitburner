/**
 * Shared token authentication for the optional file server (/files) and the
 * WebDAV view (/dav).
 *
 * Accepted credentials when a token is configured:
 *   - Authorization: Bearer <token>
 *   - Authorization: Basic <base64(user:token)>   (password must equal token)
 *   - X-Bitburner-File-Token: <token>
 *
 * An empty/unset token disables authentication (same as before).
 */
export function isFileAuthorized(req, token) {
  if (!token) return true;
  const header = req?.headers?.authorization;
  if (typeof header === "string") {
    const lower = header.toLowerCase();
    if (lower.startsWith("bearer ")) {
      if (header.slice(7).trim() === token) return true;
    }
    if (lower.startsWith("basic ")) {
      try {
        const decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8");
        const sep = decoded.indexOf(":");
        const password = sep >= 0 ? decoded.slice(sep + 1) : decoded;
        if (password === token) return true;
      } catch {
        /* ignore malformed Basic header */
      }
    }
  }
  const direct = req?.headers?.["x-bitburner-file-token"];
  return typeof direct === "string" && direct === token;
}
