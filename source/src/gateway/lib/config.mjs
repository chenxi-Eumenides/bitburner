import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// Packaged layout: <release>/server/lib/config.mjs with <release>/server/index.mjs
// and <release>/engine/server.js. Development layout:
// <repo>/source/src/gateway/lib/config.mjs (root detected four levels up).
const packagedRoot = path.resolve(here, "..", "..");
const PACKAGED =
  fs.existsSync(path.join(packagedRoot, "server", "index.mjs")) &&
  fs.existsSync(path.join(packagedRoot, "engine", "server.js"));
const ROOT = PACKAGED ? packagedRoot : path.resolve(here, "..", "..", "..", "..");

/** Default values written to config.json on first run. */
export const DEFAULT_CONFIG = {
  port: 8000,
  host: "0.0.0.0",
  dataDir: "runtime",
  legacySavePath: "runtime/legacy-import/bitburner-save-v3.0.2.json.gz",
  noLegacyImport: false,
  bodyLimitBytes: 50 * 1024 * 1024,
  fileServer: {
    enabled: false,
    token: "",
    workspaceDir: "runtime/workspace",
  },
};

function parseBool(value, key) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number" && (value === 0 || value === 1)) return value === 1;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(lower)) return true;
    if (["0", "false", "no", "off"].includes(lower)) return false;
  }
  throw new Error(`config.${key} must be a boolean`);
}

function parseIntStrict(value, key, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(n)) throw new Error(`config.${key} must be an integer`);
  return n;
}

function readString(value, key, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string") throw new Error(`config.${key} must be a string`);
  return value;
}

function loadConfigFile(configPath) {
  if (!fs.existsSync(configPath)) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n", "utf8");
    return { raw: JSON.parse(JSON.stringify(DEFAULT_CONFIG)), created: true };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (err) {
    throw new Error(`Cannot parse config file ${configPath}: ${err.message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Config file ${configPath} must contain a JSON object`);
  }
  return { raw: parsed, created: false };
}

function envBool(env, key, fallback) {
  if (env[key] === undefined || env[key] === "") return fallback;
  return parseBool(env[key], key);
}

/**
 * Load gateway configuration: defaults < config.json < environment variables.
 *
 * Config path: BITBURNER_CONFIG (resolved relative to project root) or
 * <root>/runtime/config.json (both development and packaged layouts). The file
 * is generated with defaults if missing. Relative paths in config.json are
 * resolved relative to the project root.
 */
export function loadConfig(env = process.env) {
  const root = ROOT;
  const configPath = path.resolve(root, env.BITBURNER_CONFIG?.trim() || "runtime/config.json");
  const { raw, created } = loadConfigFile(configPath);

  const rawFileServer = raw.fileServer ?? {};

  // File values (validate early so typos fail fast with a clear message).
  const filePort = parseIntStrict(raw.port, "port", DEFAULT_CONFIG.port);
  const fileHost = readString(raw.host, "host", DEFAULT_CONFIG.host);
  const fileDataDir = readString(raw.dataDir, "dataDir", DEFAULT_CONFIG.dataDir);
  const fileLegacySavePath = readString(raw.legacySavePath, "legacySavePath", DEFAULT_CONFIG.legacySavePath);
  const fileNoLegacyImport = parseBool(raw.noLegacyImport ?? DEFAULT_CONFIG.noLegacyImport, "noLegacyImport");
  const fileBodyLimit = parseIntStrict(raw.bodyLimitBytes, "bodyLimitBytes", DEFAULT_CONFIG.bodyLimitBytes);
  const fileServerEnabled = parseBool(
    rawFileServer.enabled ?? DEFAULT_CONFIG.fileServer.enabled,
    "fileServer.enabled",
  );
  const fileServerToken = readString(
    rawFileServer.token,
    "fileServer.token",
    DEFAULT_CONFIG.fileServer.token,
  );
  const fileWorkspaceDir = readString(
    rawFileServer.workspaceDir,
    "fileServer.workspaceDir",
    DEFAULT_CONFIG.fileServer.workspaceDir,
  );

  // Environment variables override the file (useful for one-off/CI runs).
  const port = parseIntStrict(env.PORT, "PORT", filePort);
  if (port < 1 || port > 65535) throw new Error("port must be between 1 and 65535");
  const host = env.HOST?.trim() || fileHost;
  const dataDirInput = env.BITBURNER_DATA_DIR?.trim() || fileDataDir;
  const dataDir = path.resolve(root, dataDirInput);
  const defaultEngineHostPath = PACKAGED
    ? path.join(root, "server", "engine-host.mjs")
    : path.join(root, "source", "src", "gateway", "engine-host.mjs");
  const defaultWebClientDir = PACKAGED
    ? path.join(root, "web")
    : path.join(root, "dist", "dev", "web-client");
  const engineHostPath = path.resolve(env.BITBURNER_ENGINE_HOST?.trim() || defaultEngineHostPath);
  const webClientDir = path.resolve(env.BITBURNER_WEB_CLIENT_DIR?.trim() || defaultWebClientDir);
  const legacySavePath = path.resolve(
    root,
    env.BITBURNER_LEGACY_SAVE?.trim() || fileLegacySavePath,
  );
  const noLegacyImport = envBool(env, "BITBURNER_NO_LEGACY_IMPORT", fileNoLegacyImport);
  const bodyLimitBytes = parseIntStrict(env.BITBURNER_BODY_LIMIT, "BITBURNER_BODY_LIMIT", fileBodyLimit);
  const fileEnabled = envBool(env, "BITBURNER_FILE_SERVER", fileServerEnabled);
  const tokenFromEnv = env.BITBURNER_FILE_TOKEN !== undefined ? env.BITBURNER_FILE_TOKEN.trim() : fileServerToken.trim();
  const workspaceDirInput =
    env.BITBURNER_WORKSPACE_DIR?.trim() || env.BITBURNER_FILE_WORKSPACE?.trim() || fileWorkspaceDir;
  const workspaceDir = path.resolve(root, workspaceDirInput);

  return {
    root,
    packaged: PACKAGED,
    configPath,
    configCreated: created,
    port,
    host,
    dataDir,
    engineHostPath,
    webClientDir,
    legacySavePath,
    noLegacyImport,
    bodyLimitBytes,
    fileServerEnabled: fileEnabled,
    fileServerToken: tokenFromEnv,
    workspaceDir,
  };
}
