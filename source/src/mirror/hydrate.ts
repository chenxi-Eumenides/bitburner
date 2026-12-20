/**
 * Pure-data hydration of a ViewSnapshot into the original global game objects.
 *
 * This is the client-side replacement of `SaveObject.loadGame` + `Engine.load`:
 * it only calls the plain load* deserializers and explicitly restores runtime
 * state (Terminal, tutorial, running-script bookkeeping). It must NEVER invoke
 * Engine.load/start, loadGame, importGame, loadAllRunningScripts,
 * startWorkerScript or any other path that boots the engine or Netscript
 * (PROTOCOL.md section 2).
 */

import type { ActiveScriptDTO, FileChangeAction, TerminalOutputDTO, ViewSnapshot } from "./types";
import { beginMirrorHydration, endMirrorHydration } from "./bypass";
import { sanitizeHtml } from "./sanitizeHtml";

import React from "react";

import { loadPlayer, setPlayer } from "../Player";
import { initBitNodeMultipliers } from "../BitNode/BitNode";
import { initSourceFiles } from "../SourceFile/SourceFiles";
import { GetAllServers, GetServer, loadAllServers } from "../Server/AllServers";
import { allContentFiles, type ContentFilePath } from "../Paths/ContentFile";
import { EditorEvents } from "../ScriptEditor/EditorData";
import { loadCompanies } from "../Company/Companies";
import { loadFactions } from "../Faction/Factions";
import { loadGo } from "../Go/SaveLoad";
import { loadDarkNet } from "../DarkNet/effects/SaveLoad";
import { rebuildDarknetNetworkFromServers } from "../DarkNet/utils/darknetNetworkUtils";
import { loadInfiltrations } from "../Infiltration/SaveLoadInfiltration";
import { loadAliases, loadGlobalAliases } from "../Alias";
import { loadStaneksGift } from "../CotMG/Helper";
import { loadStockMarket } from "../StockMarket/StockMarket";
import { loadAllGangs } from "../Gang/AllGangs";
import { loadSettings } from "../Settings/SettingsUtils";
import { Settings } from "../Settings/Settings";
import { CONSTANTS } from "../Constants";

import { Player } from "@player";
import { Terminal } from "../Terminal";
import { Output, Link, RawOutput } from "../Terminal/OutputTypes";
import { TerminalEvents } from "../Terminal/TerminalEvents";
import { ITutorial } from "../InteractiveTutorial";
import { Reviver } from "../utils/GenericReviver";
import { workerScripts } from "../Netscript/WorkerScripts";
import { WorkerScript } from "../Netscript/WorkerScript";
import { RunningScript } from "../Script/RunningScript";
import { refreshTheme } from "../Themes/ui/Theme";
import { FormatsNeedToChange } from "../ui/formatNumber";
import { commitHash } from "../utils/helpers/commitHash";

import type { Directory } from "../Paths/Directory";

let clientEngineStaticsInitialized = false;

/**
 * Initialize module-level statics that Engine.load() normally populates in the
 * original in-process game. The mirror client never runs Engine.load(), so
 * BitNodes/SourceFiles would otherwise stay empty and UI code reading them
 * (e.g. CharacterStats' CurrentBitNode) would crash.
 */
function ensureClientEngineStatics(): void {
  if (clientEngineStaticsInitialized) return;
  clientEngineStaticsInitialized = true;
  initSourceFiles();
}

/**
 * Apply a full snapshot to the local mirror. Any previous state is overwritten;
 * a new engine session therefore resets the mirror without extra work, because
 * every load* call replaces its global module state.
 */
export function hydrateFromSnapshot(snapshot: ViewSnapshot): void {
  const modules = snapshot.modules ?? ({} as ViewSnapshot["modules"]);
  ensureClientEngineStatics();
  // Capture content files before replacing the server state so editor tabs can
  // detect direct server-side file mutations that bypass fileChanged events
  // (e.g. terminal `cp`/`mv`/`rm` run through Terminal.executeCommands).
  const previousFiles = captureServerContentFiles();

  beginMirrorHydration();
  try {
    setPlayer(loadPlayer(JSON.stringify(modules.player ?? {})));
    // Engine.load() does this after loading the save; patches can change
    // bitNodeN/source files, so recompute it on every hydration.
    initBitNodeMultipliers();
    loadAllServers(JSON.stringify(modules.servers ?? {}));
    attachPublicServerExtras(modules.servers);

    loadCompanies(JSON.stringify(modules.companies ?? {}));
    loadFactions(JSON.stringify(modules.factions ?? {}), Player);
    loadGo(JSON.stringify(modules.go ?? {}));
    loadDarkNet(JSON.stringify(modules.darknet ?? {}));
    rebuildDarknetNetworkFromServers();
    loadInfiltrations(JSON.stringify(modules.infiltrations ?? {}));

    try {
      loadAliases(JSON.stringify(modules.aliases ?? {}));
    } catch (error) {
      console.warn(`mirror: Could not load Aliases from snapshot`, error);
    }
    try {
      loadGlobalAliases(JSON.stringify(modules.globalAliases ?? {}));
    } catch (error) {
      console.warn(`mirror: Could not load GlobalAliases from snapshot`, error);
    }

    // The original load path passes the serialized VersionSave here; any current
    // version string behaves identically for this purpose.
    loadStaneksGift(JSON.stringify(modules.staneksGift ?? {}), JSON.stringify(CONSTANTS.VersionNumber));

    try {
      loadStockMarket(JSON.stringify(modules.stockMarket ?? {}));
    } catch (error) {
      console.error("mirror: Couldn't load stock market:", error);
      loadStockMarket("");
    }

    loadSettings(JSON.stringify(modules.settings ?? {}));

    if (Player.gang && modules.gangs) {
      try {
        loadAllGangs(JSON.stringify(modules.gangs));
      } catch (error) {
        console.error(`mirror: Failed to load AllGangs:`, error);
      }
    }

    hydrateTerminal(snapshot.terminal);
    hydrateTutorial(snapshot.tutorial);
    hydrateActiveScripts(snapshot);
  } finally {
    endMirrorHydration();
  }

  // Initialize/refresh number formatter caches (original Engine.load emits
  // FormatsNeedToChange after loading settings). Only emit when a formatting
  // setting changed, because this event also forces a theme redraw.
  const formatSignature = JSON.stringify([
    Settings.Locale,
    Settings.UseIEC60027_2,
    Settings.hideTrailingDecimalZeros,
    Settings.hideThousandsSeparator,
    Settings.useEngineeringNotation,
    Settings.disableSuffixes,
    Settings.fractionalDigits,
    Settings.ShowMiddleNullTimeUnit,
  ]);
  if (formatSignature !== lastFormatSignature) {
    lastFormatSignature = formatSignature;
    FormatsNeedToChange.emit();
  }

  // Notify editor tabs about server file changes detected between snapshots.
  // Done after hydration so listeners observe the new server state.
  notifyServerFileChanges(previousFiles, captureServerContentFiles());

  // Refresh theme + terminal UI after (re)hydration. Refreshing the theme is
  // cheap and keeps colors in sync after settings patches.
  refreshTheme();
  TerminalEvents.emit();
}

let lastFormatSignature = "";

/**
 * Copy public-only derived fields from the projected server snapshot onto the
 * revived server instances. These fields are intentionally not part of the
 * save format / `includedKeys`, so `loadAllServers` cannot restore them itself.
 */
function attachPublicServerExtras(rawServers: unknown): void {
  if (!rawServers || typeof rawServers !== "object") return;
  for (const [hostname, entry] of Object.entries(rawServers as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object") continue;
    const wrapper = entry as { ctor?: unknown; data?: unknown };
    if (wrapper.ctor !== "DarknetServer" || !wrapper.data || typeof wrapper.data !== "object") continue;
    const server = GetServer(hostname);
    if (!server) continue;
    const data = wrapper.data as Record<string, unknown>;
    const target = server as unknown as Record<string, unknown>;
    target.passwordLength = typeof data.passwordLength === "number" ? data.passwordLength : 0;
    target.passwordFormat = typeof data.passwordFormat === "string" ? data.passwordFormat : "";
  }
}

type ServerFileSnapshot = Map<string, Map<string, string>>;

/** Snapshot all script/text file contents currently present in the mirror. */
function captureServerContentFiles(): ServerFileSnapshot {
  const files: ServerFileSnapshot = new Map();
  for (const server of GetAllServers(true)) {
    const serverFiles = new Map<string, string>();
    for (const [path, file] of allContentFiles(server)) {
      // Read the raw field directly; the content getter updates atime metadata.
      const raw = file as unknown as { code?: unknown; text?: unknown };
      const content = typeof raw.code === "string" ? raw.code : typeof raw.text === "string" ? raw.text : file.content;
      serverFiles.set(path, content);
    }
    files.set(server.hostname, serverFiles);
  }
  return files;
}

/** Emit EditorEvents for files added/changed/deleted between two hydrations. */
function notifyServerFileChanges(previous: ServerFileSnapshot, current: ServerFileSnapshot): void {
  // Keep `this` bound to EditorEvents: extracting the method into a bare
  // function loses the emitter instance and throws on `this.subscribers`.
  const emit = (hostname: string, filePath: ContentFilePath, action?: FileChangeAction): void => {
    EditorEvents.emit(hostname, filePath, action);
  };
  for (const [hostname, oldFiles] of previous) {
    const newFiles = current.get(hostname);
    if (!newFiles) {
      for (const path of oldFiles.keys()) emit(hostname, path as ContentFilePath, "delete");
      continue;
    }
    for (const [path, oldContent] of oldFiles) {
      const newContent = newFiles.get(path);
      if (newContent === undefined) {
        emit(hostname, path as ContentFilePath, "delete");
      } else if (newContent !== oldContent) {
        emit(hostname, path as ContentFilePath, "write");
      }
    }
    for (const path of newFiles.keys()) {
      if (!oldFiles.has(path)) emit(hostname, path as ContentFilePath, "write");
    }
  }
  for (const [hostname, newFiles] of current) {
    if (previous.has(hostname)) continue;
    for (const path of newFiles.keys()) emit(hostname, path as ContentFilePath, "write");
  }
}

/** Rebuild Terminal runtime state from the terminal DTO. */
function hydrateTerminal(dto: ViewSnapshot["terminal"] | undefined): void {
  // Output/Link/RawOutput constructors prepend a timestamp when
  // Settings.TimestampsFormat is set. Snapshot texts are already final, so
  // suppress the format while reconstructing the instances.
  const previousTimestampFormat = Settings.TimestampsFormat;
  try {
    Settings.TimestampsFormat = "";
    const outputHistory: (Output | Link | RawOutput)[] = [];
    for (const item of dto?.output ?? []) {
      const restored = restoreOutputItem(item);
      if (restored) outputHistory.push(restored);
    }
    if (outputHistory.length === 0) {
      outputHistory.push(new Output(`Bitburner v${CONSTANTS.VersionString} (${commitHash()})`, "primary"));
    }
    Terminal.outputHistory = outputHistory;
  } finally {
    Settings.TimestampsFormat = previousTimestampFormat;
  }

  Terminal.currDir = (dto?.currDir ?? "") as Directory;
  Terminal.commandHistory = [...(dto?.commandHistory ?? [])];
  Terminal.commandHistoryIndex = Terminal.commandHistory.length;
  Player.terminalCommandHistory = Terminal.commandHistory;

  if (dto?.busy) {
    // The real TerminalAction lives on the server. This stub only drives the
    // busy UI (input disabled + progress line) until the server reports the
    // action finished via a snapshot/patch. Cancelling long actions from the
    // client is a stage-2 command.
    Terminal.action = {
      cancel: () => {},
      finished: new Promise<void>(() => {}),
      getProgressText: () => "-".repeat(50),
    };
  } else {
    Terminal.action = null;
  }
}

function restoreOutputItem(item: TerminalOutputDTO): Output | Link | RawOutput | null {
  if (!item || typeof item !== "object") return null;
  switch (item.kind) {
    case "output":
      return new Output(item.text, item.color);
    case "link": {
      const path = Array.isArray(item.path)
        ? item.path
        : String(item.path ?? "")
            .split("/")
            .filter((part) => part.length > 0);
      return new Link(item.dashes, path, item.text);
    }
    case "raw": {
      if (typeof item.html === "string" && item.html.length > 0) {
        // Untrusted HTML came from a script's tprintRaw/printRaw on some
        // client. Always sanitize before injecting into this client's DOM.
        const safeHtml = sanitizeHtml(item.html);
        if (safeHtml.length > 0) {
          const node = React.createElement("span", {
            dangerouslySetInnerHTML: { __html: safeHtml },
          });
          return new RawOutput(node);
        }
      }
      return new RawOutput(item.text ?? "");
    }
    default:
      return null;
  }
}

function hydrateTutorial(dto: ViewSnapshot["tutorial"] | undefined): void {
  ITutorial.isRunning = dto?.isRunning ?? false;
  ITutorial.currStep = dto?.currStep ?? 0;
}

/**
 * Restore the view of running scripts: rebuild `server.runningScriptMap` from
 * the snapshot DTOs and populate the `workerScripts` pool with inert
 * WorkerScript stubs (no ns functions, no execution) so the ActiveScripts UI
 * works. This must never start a real WorkerScript.
 */
function hydrateActiveScripts(snapshot: ViewSnapshot): void {
  // Deterministic starting point: whatever loadAllServers restored from the
  // servers module is replaced by the authoritative activeScripts list.
  for (const server of GetAllServers(true)) {
    server.runningScriptMap.clear();
  }
  workerScripts.clear();

  for (const dto of snapshot.activeScripts ?? []) {
    restoreRunningScript(dto);
  }

  // Restore RAM usage (direct assignment, no clamping against maxRam).
  for (const [hostname, ramUsed] of Object.entries(snapshot.runtime?.serverRam ?? {})) {
    const server = GetServer(hostname);
    if (server) server.ramUsed = ramUsed;
  }
}

function restoreRunningScript(dto: ActiveScriptDTO): void {
  try {
    const revived: unknown = JSON.parse(JSON.stringify(dto.serialized), Reviver);
    if (!(revived instanceof RunningScript)) {
      throw new Error("Serialized data did not revive into a RunningScript instance");
    }
    const rs = revived;
    rs.pid = dto.pid ?? dto.pidField ?? -1;
    rs.parent = dto.parent ?? 0;
    rs.temporary = !!dto.temporary;
    rs.logs = [...(dto.logs ?? [])];
    rs.logUpd = false;
    rs.tailProps = null;

    const server = GetServer(dto.hostname ?? rs.server);
    if (!server) throw new Error(`Unknown server hostname: ${dto.hostname ?? rs.server}`);

    // Register on the server without starting a WorkerScript.
    server.runScript(rs);

    // Inert pool entry so ActiveScripts/LogBox UI can render the process.
    // The WorkerScript constructor validates server + script exist in the
    // mirror; failures here are non-fatal for the rest of hydration.
    const workerScript = new WorkerScript(rs, rs.pid);
    workerScripts.set(rs.pid, workerScript);
  } catch (error) {
    console.error(`mirror: Failed to restore running script (pid ${dto.pid}):`, error);
  }
}
