/**
 * Public projection for the view snapshot (PROTOCOL.md section 2).
 *
 * The snapshot is served to every client through `/api/state`, WS snapshots
 * and command `sync` responses, so it must only contain data that is
 * legitimately obtainable in the game. Raw official save objects are never
 * forwarded:
 * - Darknet servers never expose their raw `password`; UI display values are
 *   derived server-side (`passwordLength` / `passwordFormat`), and details for
 *   nodes outside the visible part of the network are withheld.
 * - Stock market objects never expose the hidden second-order forecast field;
 *   forecast-related fields are neutralised until the player owns 4S data.
 * - Coding contract problem state is only available through the on-demand
 *   `contract.inspect` query, never through the broadcast snapshot.
 *
 * The projection keeps the serializer wrapper shape (`{ ctor, data }`) so the
 * existing pure loaders can hydrate the mirror without running game logic.
 */
import { Player } from "@player";
import { GetAllServers } from "../../Server/AllServers";
import { DarknetServer } from "../../Server/DarknetServer";
import { getPasswordType } from "../../DarkNet/controllers/ServerGenerator";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { StockMarket } from "../../StockMarket/StockMarket";
import { Replacer } from "../../utils/GenericReviver";

type JsonObject = Record<string, unknown>;

interface CtorWrapper {
  ctor?: unknown;
  data?: unknown;
}

const STOCK_PUBLIC_KEYS = [
  "b",
  "cap",
  "lastPrice",
  "maxShares",
  "mv",
  "name",
  "otlkMag",
  "playerAvgPx",
  "playerAvgShortPx",
  "playerShares",
  "playerShortShares",
  "price",
  "priceHistory",
  "shareTxForMovement",
  "shareTxUntilMovement",
  "spreadPerc",
  "symbol",
  "totalShares",
] as const;

const STOCK_MARKET_TOP_KEYS = new Set(["lastUpdate", "Orders", "storedCycles", "ticksUntilCycle"]);

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function serializeWithReplacer(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, Replacer));
}

/**
 * How far into the Darknet network the player can currently see in the UI.
 * Mirrors NetworkDisplayWrapper: furthest owned node + visibility margin.
 */
export function getDarknetVisibilityDepth(): number {
  let deepestOwned = 0;
  for (const server of GetAllServers(true)) {
    if (server instanceof DarknetServer && server.hasAdminRights && typeof server.depth === "number") {
      deepestOwned = Math.max(deepestOwned, server.depth);
    }
  }
  return deepestOwned + 3;
}

export function isDarknetServerVisible(server: DarknetServer, visibilityDepth = getDarknetVisibilityDepth()): boolean {
  if (server.hasAdminRights) return true;
  if (server.hostname === SpecialServers.DarkWeb) return true;
  if (typeof server.depth !== "number" || server.depth < 0) return true;
  return server.depth < visibilityDepth;
}

function emptyJsonMap(): { ctor: "JSONMap"; data: unknown[] } {
  return { ctor: "JSONMap", data: [] };
}

function sanitizeContracts(rawContracts: unknown): unknown[] {
  if (!Array.isArray(rawContracts)) return [];
  return rawContracts.map((entry) => {
    let fn: unknown = undefined;
    if (isObject(entry)) {
      const wrapper = entry as CtorWrapper;
      const data = isObject(wrapper.data) ? wrapper.data : undefined;
      fn = data?.fn ?? entry.fn;
    }
    return { ctor: "CodingContract", data: { fn, state: null } };
  });
}

function sanitizeRegularServer(data: JsonObject): void {
  if (data.contracts !== undefined) data.contracts = sanitizeContracts(data.contracts);
}

function sanitizeDarknetServer(
  data: JsonObject,
  server: DarknetServer,
  visibilityDepth: number,
): void {
  const visible = isDarknetServerVisible(server, visibilityDepth);
  const password = typeof server.password === "string" ? server.password : "";
  // Never ship the raw password, under any visibility state.
  delete data.password;
  data.passwordLength = visible ? password.length : 0;
  data.passwordFormat = visible ? getPasswordType(password) : "";

  if (!visible) {
    // Structural fields needed to keep the map consistent are retained, but
    // hints, caches, content and model details for deeper nodes are withheld.
    data.modelId = "";
    data.staticPasswordHint = "";
    data.passwordHintData = "";
    data.difficulty = 0;
    data.requiredCharismaSkill = 0;
    data.logTrafficInterval = 0;
    data.caches = [];
    data.messages = [];
    data.programs = [];
    data.contracts = [];
    data.scripts = emptyJsonMap();
    data.textFiles = emptyJsonMap();
    return;
  }

  if (!server.hasAdminRights) {
    // The auth prompt only needs public server details; file/cache/contract
    // listings are hidden until the player actually roots the node.
    data.caches = [];
    data.messages = [];
    data.programs = [];
    data.contracts = [];
    data.scripts = emptyJsonMap();
    data.textFiles = emptyJsonMap();
    return;
  }

  if (data.contracts !== undefined) data.contracts = sanitizeContracts(data.contracts);
}

/** Build the public `modules.servers` object for the view snapshot. */
export function projectServersForView(): JsonObject {
  const visibilityDepth = getDarknetVisibilityDepth();
  const out: JsonObject = {};
  for (const server of GetAllServers(true)) {
    const raw = serializeWithReplacer(server);
    if (!isObject(raw) || !isObject(raw.data)) continue;
    const data = raw.data;
    if (server instanceof DarknetServer) {
      sanitizeDarknetServer(data, server, visibilityDepth);
    } else {
      sanitizeRegularServer(data);
    }
    out[server.hostname] = raw;
  }
  return out;
}

function sanitizeStockEntry(entry: unknown): unknown {
  if (!isObject(entry)) return entry;
  const wrapper = entry as CtorWrapper;
  if (wrapper.ctor !== "Stock" || !isObject(wrapper.data)) return entry;
  const source = wrapper.data;
  const data: JsonObject = {};
  for (const key of STOCK_PUBLIC_KEYS) {
    if (Object.hasOwn(source, key)) data[key] = source[key];
  }
  if (!Player.has4SData) {
    // Forecast/volatility are only legitimately visible with 4S data.
    data.b = false;
    data.mv = 0;
    data.otlkMag = 0;
  }
  return { ...wrapper, data };
}

/** Build the public `modules.stockMarket` object for the view snapshot. */
export function projectStockMarketForView(): unknown {
  const raw = serializeWithReplacer(StockMarket);
  if (!isObject(raw)) return raw;
  for (const [key, value] of Object.entries(raw)) {
    if (STOCK_MARKET_TOP_KEYS.has(key)) continue;
    raw[key] = sanitizeStockEntry(value);
  }
  return raw;
}

/** Serialize Player through the same public path as the rest of the snapshot. */
export function projectPlayerForView(): unknown {
  return serializeWithReplacer(Player);
}
