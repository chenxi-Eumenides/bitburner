/**
 * ViewSnapshot capture (PROTOCOL.md section 2).
 *
 * Produces the independent view DTO synced to clients: plain JSON data for
 * every module the UI needs, a structured terminal history, running script
 * instances and runtime info. This is NOT the official SaveData wrapper;
 * clients hydrate their mirror with pure loaders only.
 *
 * Everything reuses the original serializers (Replacer / saveAllServers /
 * get*Save) so hydration round-trips through the original load* functions.
 */

import { Player } from "@player";
import { CONSTANTS } from "../Constants";
import { GetAllServers, saveAllServers } from "../Server/AllServers";
import { getCompaniesSave } from "../Company/Companies";
import { getFactionsSave } from "../Faction/Factions";
import { Aliases, GlobalAliases } from "../Alias";
import { StockMarket } from "../StockMarket/StockMarket";
import { Settings } from "../Settings/Settings";
import { AllGangs } from "../Gang/AllGangs";
import { staneksGift } from "../CotMG/Helper";
import { getGoSave } from "../Go/SaveLoad";
import { getDarkNetSave } from "../DarkNet/effects/SaveLoad";
import { InfiltrationState } from "../Infiltration/formulas/game";
import { Terminal } from "../Terminal";
import { ITutorial } from "../InteractiveTutorial";
import { Link, Output, RawOutput } from "../Terminal/OutputTypes";
import { workerScripts } from "../Netscript/WorkerScripts";
import { Replacer } from "../utils/GenericReviver";
import { sanitizeHtml } from "../mirror/sanitizeHtml";

/** Maximum recursion depth for React node -> text conversion. */
const MAX_NODE_DEPTH = 10;

/** Strip HTML tags / decode the few entities the game emits. */
export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Convert an arbitrary UI payload (string | number | React.ReactNode) into
 * readable text for events and terminal DTOs. Never throws; falls back to a
 * placeholder for anything unprintable.
 */
export function reactNodeToText(node: unknown, depth = 0): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string") return node;
  if (typeof node === "number" || typeof node === "bigint") return String(node);
  if (depth > MAX_NODE_DEPTH) return "[unprintable]";
  if (Array.isArray(node)) return node.map((child) => reactNodeToText(child, depth + 1)).join("");
  if (typeof node === "object") {
    const element = node as {
      props?: {
        children?: unknown;
        dangerouslySetInnerHTML?: { __html?: unknown };
        // Common text-bearing props of small functional wrapper components
        // (e.g. ls' ClickableContentFileLink / ClickableMessageLink).
        path?: unknown;
        text?: unknown;
        label?: unknown;
        title?: unknown;
        message?: unknown;
        colSize?: unknown;
      };
    };
    if (element.props && typeof element.props === "object") {
      const html = element.props.dangerouslySetInnerHTML;
      if (html && typeof html.__html === "string") return stripHtml(html.__html);
      // SegmentGrid renders a list of links/files in a CSS grid. Join its
      // children with spaces so plain-text mirrors stay readable.
      if (typeof element.props.colSize === "string" && Array.isArray(element.props.children)) {
        const cells = element.props.children
          .map((child) => reactNodeToText(child, depth + 1))
          .filter((text) => text !== "");
        if (cells.length > 0) return cells.join(" ");
      }
      const inner = reactNodeToText(element.props.children, depth + 1);
      if (inner !== "") return inner;
      // Wrapper components may expose their visible text via props instead of
      // children. The original components decide layout; the mirror only needs
      // a faithful textual fallback for terminal output.
      for (const key of ["path", "text", "label", "title", "message"] as const) {
        const value = element.props[key];
        if (typeof value === "string" && value !== "") return value;
      }
    }
    try {
      const text = String(node);
      if (text !== "[object Object]") return text;
    } catch {
      // Fall through to the placeholder.
    }
    return "[ui element]";
  }
  return "[ui element]";
}

/**
 * JSON round-trip with the original Replacer. Guarded: a serialization
 * failure must never crash the sync loop, so failures log and return the
 * fallback instead.
 */
function safeJsonClone(value: unknown, fallback: unknown, label: string): unknown {
  try {
    return JSON.parse(JSON.stringify(value, Replacer));
  } catch (error) {
    console.error(`[view] failed to serialize ${label}:`, error);
    return fallback;
  }
}

export interface TerminalOutputDto {
  kind: "output" | "link" | "raw";
  text?: string;
  color?: string;
  path?: string[];
  dashes?: string;
  html?: string;
}

export interface ActiveScriptDto {
  pid: number;
  hostname: string;
  serialized: unknown;
  pidField: number;
  parent: number;
  temporary: boolean;
  logs: string[];
}

export interface ViewSnapshot {
  protocol: number;
  gameVersion: string;
  version: number;
  serverTime: number;
  modules: Record<string, unknown>;
  terminal: {
    currDir: string;
    commandHistory: string[];
    output: TerminalOutputDto[];
    busy: boolean;
  };
  tutorial: { isRunning: boolean; currStep: number };
  activeScripts: ActiveScriptDto[];
  runtime: { serverRam: Record<string, number> };
  meta: {
    money: number;
    hacking: number;
    bitNodeN: number;
    totalPlaytime: number;
    runningScripts: number;
    activeScriptCount: number;
  };
}

/** Structured DTO for one entry of Terminal.outputHistory. */
function terminalOutputToDto(item: unknown): TerminalOutputDto {
  if (item instanceof Output) return { kind: "output", text: item.text, color: item.color };
  if (item instanceof Link) return { kind: "link", path: [...item.path], text: item.text, dashes: item.dashes };
  // RawOutput (or unknown): extract readable text and any inline HTML payloads.
  const raw = (item as { raw?: unknown } | null)?.raw ?? item;
  const htmlParts: string[] = [];
  collectDangerouslySetHtml(raw, htmlParts, 0);
  const dto: TerminalOutputDto = { kind: "raw", text: reactNodeToText(raw) };
  if (htmlParts.length > 0) {
    // Defense in depth: strip dangerous markup before it leaves the engine.
    // The browser hydration path re-sanitizes with DOMParser before injecting
    // into the DOM (the engine runs in Node without a DOM).
    const safeHtml = sanitizeHtml(htmlParts.join(""));
    if (safeHtml.length > 0) dto.html = safeHtml;
  }
  return dto;
}

function collectDangerouslySetHtml(node: unknown, out: string[], depth: number): void {
  if (depth > MAX_NODE_DEPTH || node === null || node === undefined || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) collectDangerouslySetHtml(child, out, depth + 1);
    return;
  }
  const element = node as { props?: { children?: unknown; dangerouslySetInnerHTML?: { __html?: unknown } } };
  const props = element?.props;
  if (!props || typeof props !== "object") return;
  const html = props.dangerouslySetInnerHTML;
  if (html && typeof html.__html === "string") out.push(html.__html);
  collectDangerouslySetHtml(props.children, out, depth + 1);
}

/** Capture the full view snapshot. Synchronous and side-effect free. */
export function captureViewSnapshot(version: number): ViewSnapshot {
  // saveAllServers() honors Settings.ExcludeRunningScriptsFromSave; capture
  // with the current setting untouched so this mirrors official saves.
  const serversModule = safeJsonClone(JSON.parse(saveAllServers()), {}, "servers");

  const modules: Record<string, unknown> = {
    player: safeJsonClone(Player, {}, "player"),
    servers: serversModule,
    companies: safeJsonClone(getCompaniesSave(), {}, "companies"),
    factions: safeJsonClone(getFactionsSave(), {}, "factions"),
    aliases: Object.fromEntries(Aliases.entries()),
    globalAliases: Object.fromEntries(GlobalAliases.entries()),
    stockMarket: safeJsonClone(StockMarket, {}, "stockMarket"),
    settings: safeJsonClone(Settings, {}, "settings"),
    gangs: Player.gang ? safeJsonClone(AllGangs, {}, "gangs") : null,
    staneksGift: safeJsonClone(staneksGift, {}, "staneksGift"),
    go: safeJsonClone(getGoSave(), {}, "go"),
    darknet: safeJsonClone(getDarkNetSave(), {}, "darknet"),
    infiltrations: safeJsonClone(InfiltrationState, {}, "infiltrations"),
  };

  let runningScriptsCount = 0;
  const serverRam: Record<string, number> = {};
  for (const server of GetAllServers(true)) {
    serverRam[server.hostname] = server.ramUsed;
    for (const byPid of server.runningScriptMap.values()) runningScriptsCount += byPid.size;
  }

  const activeScripts: ActiveScriptDto[] = [];
  for (const [pid, ws] of workerScripts) {
    activeScripts.push({
      pid,
      hostname: ws.hostname,
      serialized: safeJsonClone(ws.scriptRef, null, `runningScript#${pid}`),
      pidField: pid,
      parent: ws.scriptRef.parent,
      temporary: ws.scriptRef.temporary,
      logs: ws.scriptRef.logs.map((entry) => reactNodeToText(entry)),
    });
  }

  return {
    protocol: 1,
    gameVersion: CONSTANTS.VersionString,
    version,
    serverTime: Date.now(),
    modules,
    terminal: {
      currDir: String(Terminal.currDir),
      commandHistory: [...Terminal.commandHistory],
      output: Terminal.outputHistory.map(terminalOutputToDto),
      busy: Terminal.action !== null,
    },
    tutorial: { isRunning: ITutorial.isRunning, currStep: ITutorial.currStep },
    activeScripts,
    runtime: { serverRam },
    meta: {
      money: Player.money,
      hacking: Player.skills.hacking,
      bitNodeN: Player.bitNodeN,
      totalPlaytime: Player.totalPlaytime,
      runningScripts: runningScriptsCount,
      activeScriptCount: workerScripts.size,
    },
  };
}
