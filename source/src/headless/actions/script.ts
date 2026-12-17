/**
 * Phase-2 server-side action registry: GameRoot / scripts / editor / routing
 * / import-export / prestige / infiltration / contracts.
 * Owned by the script-control migration lane.
 *
 * Every handler is a thin wrapper around the original game function/method so
 * that the server FIFO performs the authoritative write; clients only send the
 * action name + serializable arguments (see mirror/actions.ts).
 */
import type { ActionHandler } from "./world";
import type { BitNodeBooleanOptions, BitNodeOptions, ScriptArg } from "@nsdefs";

import { Player } from "@player";
import { CompletedProgramName, LocationName } from "@enums";

import { Terminal } from "../../Terminal";
import { GetServer } from "../../Server/AllServers";
import type { BaseServer } from "../../Server/BaseServer";
import type { RunningScript } from "../../Script/RunningScript";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { prestigeWorkerScripts, createRunningScriptInstance, startWorkerScript } from "../../NetscriptWorker";
import { calculateAchievements } from "../../Achievements/Achievements";
import { killAllScripts } from "../../Netscript/killWorkerScript";
import { saveGame } from "../../SaveObject";
import { installAugmentations } from "../../Augmentation/AugmentationHelpers";
import { iTutorialEnd, iTutorialNextStep, iTutorialPrevStep, iTutorialStart } from "../../InteractiveTutorial";
import { performBitNodeChange } from "../../RedPill";
import { recentScripts } from "../../Netscript/RecentScripts";
import { findRunningScriptByPid } from "../../Script/ScriptHelpers";
import { resolveScriptFilePath } from "../../Paths/ScriptFilePath";
import { JSONMap } from "../../Types/Jsonable";
import type { PositiveInteger } from "../../types";

function toStringArg(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Action argument ${name} must be a non-empty string`);
  }
  return value;
}

function toFiniteNumber(value: unknown, name: string): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) {
    throw new Error(`Action argument ${name} must be a finite number`);
  }
  return num;
}

function toBoolean(value: unknown): boolean {
  return value === true;
}

// ---------------------------------------------------------------------------
// Routing / player state helpers (GameRoot)
// ---------------------------------------------------------------------------

function gotoLocation(location: unknown): { location: string } {
  const target = toStringArg(location, "location") as LocationName;
  Player.gotoLocation(target);
  return { location: target };
}

function stopFocusing(): { stopped: true } {
  Player.stopFocusing();
  return { stopped: true };
}

function prestigeWorkerScriptsAction(): { killed: true } {
  prestigeWorkerScripts();
  return { killed: true };
}

function calculateAchievementsAction(): { calculated: true } {
  calculateAchievements();
  return { calculated: true };
}

async function killAllScriptsAction(): Promise<{ killed: true; saved: true }> {
  // Original GameRoot "force kill" case: clean up every running script (which
  // also clears runningScriptMap / RAM / workerScripts) and persist the state.
  killAllScripts();
  await saveGame(false);
  return { killed: true, saved: true };
}

function reactivateTutorial(): { tutorialStarted: true } {
  prestigeWorkerScripts();
  Player.getHomeComputer().pushProgram(CompletedProgramName.nuke);
  Terminal.connectToServer(SpecialServers.Home);
  iTutorialStart();
  return { tutorialStarted: true };
}

function installAugmentationsAction(force?: unknown): { installed: boolean } {
  const result = installAugmentations(toBoolean(force));
  return { installed: result };
}

function iTutorialNextStepAction(): { stepped: true } {
  iTutorialNextStep();
  return { stepped: true };
}

function iTutorialPrevStepAction(): { stepped: true } {
  iTutorialPrevStep();
  return { stepped: true };
}

function iTutorialEndAction(): { ended: true } {
  iTutorialEnd();
  return { ended: true };
}

// ---------------------------------------------------------------------------
// Script control (ActiveScripts / LogBoxManager)
// ---------------------------------------------------------------------------

interface RerunScriptPayload {
  pid?: unknown;
  hostname?: unknown;
  server?: unknown;
  filename?: unknown;
  args?: unknown;
  threads?: unknown;
  temporary?: unknown;
}

/**
 * Equivalent of clicking "Re-run script" in a LogBox. Mirrors the original
 * LogBoxManager.run(): reuse the dead RunningScript from recentScripts when
 * available (resetting runtime fields), otherwise construct a fresh instance
 * from the serializable script reference data, then start it.
 */
function rerunScript(rawPayload: unknown): { pid: number } {
  const payload = (rawPayload && typeof rawPayload === "object" ? rawPayload : {}) as RerunScriptPayload;
  const requestedPid = Math.trunc(toFiniteNumber(payload.pid, "pid"));
  if (requestedPid <= 0) throw new Error("Action argument pid must be a positive integer");

  if (findRunningScriptByPid(requestedPid) !== null) {
    throw new Error(`Script with pid ${requestedPid} is already running`);
  }

  const hostname = payload.hostname ?? payload.server;
  const requestedServer = typeof hostname === "string" && hostname.length > 0 ? GetServer(hostname) : null;

  const recent = recentScripts.find((entry) => entry.runningScript.pid === requestedPid)?.runningScript;
  let server: BaseServer;
  let runningScript: RunningScript;

  if (recent) {
    const resolved = requestedServer ?? GetServer(recent.server);
    if (resolved === null) {
      throw new Error(`Server ${String(hostname ?? recent.server)} does not exist`);
    }
    server = resolved;
    const baseScript = server.scripts.get(recent.filename);
    if (!baseScript) {
      throw new Error(`Could not launch script. The script ${recent.filename} no longer exists on ${server.hostname}.`);
    }
    const ramUsage = baseScript.getRamUsage(server.scripts);
    if (!ramUsage) {
      throw new Error(`Could not calculate ram usage for ${recent.filename} on ${server.hostname}.`);
    }
    // Reset fields exactly like the original LogBox run() path.
    recent.ramUsage = ramUsage;
    recent.dataMap = new Map();
    recent.onlineExpGained = 0;
    recent.onlineMoneyMade = 0;
    recent.onlineRunningTime = 0.01;
    runningScript = recent;
  } else {
    if (requestedServer === null) {
      throw new Error(`Server ${String(hostname)} does not exist`);
    }
    server = requestedServer;
    const filename = toStringArg(payload.filename, "filename");
    const scriptPath = resolveScriptFilePath(filename);
    if (!scriptPath) throw new Error(`Invalid script path: ${filename}`);
    const threads = Math.trunc(toFiniteNumber(payload.threads ?? 1, "threads"));
    if (threads <= 0) throw new Error("Action argument threads must be a positive integer");
    const args = Array.isArray(payload.args) ? (payload.args as ScriptArg[]) : [];
    const result = createRunningScriptInstance(
      server,
      scriptPath,
      {
        threads: threads as PositiveInteger,
        temporary: toBoolean(payload.temporary),
        preventDuplicates: false,
      },
      args,
    );
    if (!result.success) throw new Error(result.message);
    runningScript = result.runningScript;
  }

  const pid = startWorkerScript(runningScript, server);
  if (pid <= 0) throw new Error("Failed to start worker script");
  return { pid };
}

// ---------------------------------------------------------------------------
// BitNode / prestige
// ---------------------------------------------------------------------------

function deserializeBitNodeOptions(value: unknown): BitNodeOptions {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Action argument bitNodeOptions must be an object");
  }
  const raw = value as Record<string, unknown>;
  let sourceFileOverrides: JSONMap<number, number>;
  const rawOverrides = raw.sourceFileOverrides;
  if (rawOverrides instanceof JSONMap) {
    sourceFileOverrides = new JSONMap(rawOverrides);
  } else if (Array.isArray(rawOverrides)) {
    sourceFileOverrides = new JSONMap(rawOverrides as [number, number][]);
  } else if (rawOverrides instanceof Map) {
    sourceFileOverrides = new JSONMap(rawOverrides as Map<number, number>);
  } else if (rawOverrides === undefined || rawOverrides === null) {
    sourceFileOverrides = new JSONMap<number, number>();
  } else {
    throw new Error("bitNodeOptions.sourceFileOverrides must be an array of [number, number] pairs");
  }

  const rawIntelligence = raw.intelligenceOverride;
  const intelligenceOverride =
    rawIntelligence === undefined || rawIntelligence === null
      ? undefined
      : Math.trunc(toFiniteNumber(rawIntelligence, "bitNodeOptions.intelligenceOverride"));

  const booleanOptions: BitNodeBooleanOptions = {
    restrictHomePCUpgrade: toBoolean(raw.restrictHomePCUpgrade),
    disableGang: toBoolean(raw.disableGang),
    disableCorporation: toBoolean(raw.disableCorporation),
    disableBladeburner: toBoolean(raw.disableBladeburner),
    disable4SData: toBoolean(raw.disable4SData),
    disableHacknetServer: toBoolean(raw.disableHacknetServer),
    disableSleeveExpAndAugmentation: toBoolean(raw.disableSleeveExpAndAugmentation),
  };

  return {
    sourceFileOverrides,
    intelligenceOverride,
    ...booleanOptions,
  };
}

function enterBitNodeAction(
  isFlume: unknown,
  destroyedBitNode: unknown,
  newBitNode: unknown,
  rawBitNodeOptions: unknown,
): { bitNodeN: number } {
  const flume = toBoolean(isFlume);
  const destroyed = Math.trunc(toFiniteNumber(destroyedBitNode, "destroyedBitNode"));
  const target = Math.trunc(toFiniteNumber(newBitNode, "newBitNode"));
  const bitNodeOptions = deserializeBitNodeOptions(rawBitNodeOptions);
  performBitNodeChange(flume, destroyed, target, bitNodeOptions);
  return { bitNodeN: target };
}

// ---------------------------------------------------------------------------
// Terminal helpers
// ---------------------------------------------------------------------------

function terminalCancel(): { cancelled: boolean } {
  if (Terminal.action === null) return { cancelled: false };
  Terminal.action.cancel();
  return { cancelled: true };
}

function terminalPrint(text: unknown): { printed: true } {
  Terminal.print(toStringArg(text, "text"));
  return { printed: true };
}

export const actions: Record<string, ActionHandler> = {
  // GameRoot routing / state side effects
  "game.gotoLocation": gotoLocation,
  "game.stopFocusing": stopFocusing,
  "game.prestigeWorkerScripts": prestigeWorkerScriptsAction,
  "game.calculateAchievements": calculateAchievementsAction,
  "game.killAllScripts": killAllScriptsAction,
  "game.reactivateTutorial": reactivateTutorial,
  "game.installAugmentations": installAugmentationsAction,
  "game.softReset": () => installAugmentationsAction(true),
  "game.iTutorialNextStep": iTutorialNextStepAction,
  "game.iTutorialPrevStep": iTutorialPrevStepAction,
  "game.iTutorialEnd": iTutorialEndAction,

  // ActiveScripts / LogBoxManager
  "game.rerunScript": rerunScript,

  // BitNode / Red Pill
  "game.enterBitNode": enterBitNodeAction,

  // Terminal action cancellation / prompt echo
  "terminal.cancel": terminalCancel,
  "terminal.print": terminalPrint,
};
