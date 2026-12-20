/**
 * Public on-demand read queries (PROTOCOL.md section 6.3).
 *
 * Queries are read-only: they never enter the command FIFO and never mutate
 * game state. They expose data that is legitimately obtainable in-game but
 * intentionally kept out of the broadcast snapshot (file contents/metadata,
 * contract problem details, darknet public server details, RAM calculation,
 * static Netscript definitions). Every query applies the same visibility
 * gates as the original game UI/NS APIs.
 */
import { GetServer } from "../../Server/AllServers";
import { DarknetServer } from "../../Server/DarknetServer";
import type { BaseServer } from "../../Server/BaseServer";
import type { ScriptFilePath } from "../../Paths/ScriptFilePath";
import { hasDarknetAccess } from "../../DarkNet/utils/darknetAuthUtils";
import { getPasswordType } from "../../DarkNet/controllers/ServerGenerator";
import { isDarknetServerVisible } from "./projection";
import libSource from "../../ScriptEditor/NetscriptDefinitions.d.ts?raw";

type JsonObject = Record<string, unknown>;

export interface PublicQueryResult {
  name: string;
  result: unknown;
  version?: number;
}

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(params: JsonObject, key: string): string {
  const value = params[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`params.${key} must be a non-empty string`);
  }
  return value;
}

function getServerOrThrow(hostname: string): BaseServer {
  const server = GetServer(hostname);
  if (!server) throw new Error(`Server does not exist: ${hostname}`);
  return server;
}

/** Gate darknet reads on the same access/visibility rules as the UI. */
function assertServerReadable(server: BaseServer): void {
  if (!(server instanceof DarknetServer)) return;
  if (!hasDarknetAccess()) throw new Error("Darknet access is required");
  if (!isDarknetServerVisible(server)) throw new Error("Darknet server is not available");
}

function fileMetadata(file: { metadata?: { plain?: () => Record<string, unknown> } }): Record<string, unknown> {
  try {
    return file.metadata?.plain?.() ?? {};
  } catch {
    return {};
  }
}

function rawFileContent(file: { code?: unknown; text?: unknown }): string {
  // Read raw fields directly so opening metadata timestamps are not mutated.
  if (typeof file.code === "string") return file.code;
  if (typeof file.text === "string") return file.text;
  return "";
}

function fileSize(content: string): number {
  return new TextEncoder().encode(content).length;
}

type FileKind = "script" | "text" | "contract" | "message" | "program" | "cache";

interface PublicFileEntry {
  filename: string;
  kind: FileKind;
  size?: number;
  metadata?: Record<string, unknown>;
}

function collectServerFiles(server: BaseServer): PublicFileEntry[] {
  const files: PublicFileEntry[] = [];
  for (const [filename, script] of server.scripts) {
    const content = rawFileContent(script);
    files.push({
      filename: String(filename),
      kind: "script",
      size: fileSize(content),
      metadata: fileMetadata(script),
    });
  }
  for (const [filename, textFile] of server.textFiles) {
    const content = rawFileContent(textFile);
    files.push({
      filename: String(filename),
      kind: "text",
      size: fileSize(content),
      metadata: fileMetadata(textFile),
    });
  }
  for (const contract of server.contracts) {
    files.push({ filename: String(contract.fn), kind: "contract" });
  }
  for (const message of server.messages) {
    files.push({ filename: String(message), kind: "message" });
  }
  for (const program of server.programs) {
    files.push({ filename: String(program), kind: "program" });
  }
  if (server instanceof DarknetServer) {
    for (const cache of server.caches) {
      files.push({ filename: String(cache), kind: "cache" });
    }
  }
  return files;
}

function lookupContentFile(server: BaseServer, filename: string): {
  entry: PublicFileEntry;
  content: string;
} | null {
  const script = server.scripts.get(filename as ScriptFilePath);
  if (script) {
    const content = rawFileContent(script);
    return {
      entry: {
        filename,
        kind: "script",
        size: fileSize(content),
        metadata: fileMetadata(script),
      },
      content,
    };
  }
  const textFile = server.textFiles.get(filename as never);
  if (textFile) {
    const content = rawFileContent(textFile);
    return {
      entry: {
        filename,
        kind: "text",
        size: fileSize(content),
        metadata: fileMetadata(textFile),
      },
      content,
    };
  }
  return null;
}

function fileList(params: JsonObject): unknown {
  const hostname = requireString(params, "hostname");
  const server = getServerOrThrow(hostname);
  assertServerReadable(server);
  return { hostname, files: collectServerFiles(server) };
}

function fileRead(params: JsonObject): unknown {
  const hostname = requireString(params, "hostname");
  const filename = requireString(params, "filename");
  const server = getServerOrThrow(hostname);
  assertServerReadable(server);
  const found = lookupContentFile(server, filename);
  if (!found) throw new Error(`File does not exist: ${filename}`);
  const { entry, content } = found;
  return {
    filename: entry.filename,
    kind: entry.kind,
    size: entry.size,
    metadata: entry.metadata,
    content,
  };
}

function fileStat(params: JsonObject): unknown {
  const hostname = requireString(params, "hostname");
  const filename = requireString(params, "filename");
  const server = getServerOrThrow(hostname);
  assertServerReadable(server);
  const found = lookupContentFile(server, filename);
  if (!found) throw new Error(`File does not exist: ${filename}`);
  return { ...found.entry };
}

function calculateRam(params: JsonObject): unknown {
  const hostname = requireString(params, "hostname");
  const filename = requireString(params, "filename");
  const server = getServerOrThrow(hostname);
  assertServerReadable(server);
  const script = server.scripts.get(filename as ScriptFilePath);
  if (!script) throw new Error(`File does not exist or is not a script: ${filename}`);
  // getRamUsage is the original calculator; it lazily compiles the script and
  // stores the result on the script object (the same path NS uses).
  const ramUsage = script.getRamUsage(server.scripts);
  if (ramUsage === null || ramUsage === undefined) {
    throw new Error(`Cannot calculate RAM usage for ${filename}`);
  }
  return { hostname, filename, ramUsage };
}

function contractInspect(params: JsonObject): unknown {
  const hostname = requireString(params, "hostname");
  const filename = requireString(params, "filename");
  const server = getServerOrThrow(hostname);
  assertServerReadable(server);
  const contract = server.getContract(filename);
  if (!contract) throw new Error(`Contract does not exist: ${filename}`);
  return {
    hostname,
    filename: contract.fn,
    type: contract.getType(),
    data: contract.getData(),
    description: contract.getDescription(),
    difficulty: contract.getDifficulty(),
    tries: contract.tries,
    maxTries: contract.getMaxNumTries(),
  };
}

function darknetServerDetails(params: JsonObject): unknown {
  const hostname = requireString(params, "hostname");
  const server = getServerOrThrow(hostname);
  if (!(server instanceof DarknetServer)) throw new Error(`Not a darknet server: ${hostname}`);
  if (!hasDarknetAccess()) throw new Error("Darknet access is required");
  if (!isDarknetServerVisible(server)) throw new Error("Darknet server is not available");
  const passwordLength = typeof server.password === "string" ? server.password.length : 0;
  const passwordFormat = typeof server.password === "string" ? getPasswordType(server.password) : "";
  return {
    hostname: server.hostname,
    modelId: server.modelId,
    staticPasswordHint: server.staticPasswordHint,
    passwordHintData: server.passwordHintData,
    passwordLength,
    passwordFormat,
    requiredCharismaSkill: server.requiredCharismaSkill,
    difficulty: server.difficulty,
    depth: server.depth,
    blockedRam: server.blockedRam,
    logTrafficInterval: server.logTrafficInterval,
    isStationary: server.isStationary,
    hasAdminRights: server.hasAdminRights,
  };
}

function definitionsGet(): unknown {
  return { definitions: libSource };
}

export const PUBLIC_QUERIES: Record<string, (params: JsonObject) => unknown> = {
  "file.list": fileList,
  "file.read": fileRead,
  "file.stat": fileStat,
  "script.calculateRam": calculateRam,
  "contract.inspect": contractInspect,
  "darknet.serverDetails": darknetServerDetails,
  "definitions.get": definitionsGet,
};

export function listPublicQueries(): string[] {
  return Object.keys(PUBLIC_QUERIES);
}

export function runPublicQuery(name: string, params: unknown): unknown {
  if (typeof name !== "string" || name.length === 0) {
    throw new Error("query name must be a non-empty string");
  }
  const handler = PUBLIC_QUERIES[name];
  if (!handler) throw new Error(`Unknown query: ${name}`);
  if (params !== undefined && params !== null && !isObject(params)) {
    throw new Error("query params must be an object");
  }
  return handler(params ?? {});
}
