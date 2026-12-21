/**
 * Phase-1 command executor (PROTOCOL.md sections 1 and 4).
 *
 * All game writes enter a single FIFO queue in the engine process. Each
 * command is validated, executed with the ORIGINAL game functions, and
 * returns a CommandOutcome; failures are returned as { ok:false, error }
 * and never crash the engine.
 */

import { Player } from "@player";
import { GetServer } from "../Server/AllServers";
import { resolveFilePath } from "../Paths/FilePath";
import { hasScriptExtension } from "../Paths/ScriptFilePath";
import { hasTextExtension } from "../Paths/TextFilePath";
import type { ContentFilePath } from "../Paths/ContentFile";
import type { BaseServer } from "../Server/BaseServer";
import { Terminal } from "../Terminal";
import { AlertEvents } from "../ui/React/AlertManager";
import { Settings } from "../Settings/Settings";
import { saveGame, getSaveData, getSaveFileName } from "../SaveObject";
import { encodeJsonSaveString } from "../utils/SaveDataUtils";
import type { SaveData } from "../types";
import type { ScriptArg } from "@nsdefs";
import { DarknetServer } from "../Server/DarknetServer";
import { hasDarknetAccess } from "../DarkNet/utils/darknetAuthUtils";
import { getSharedChars } from "../DarkNet/utils/darknetAuthUtils";
import { getAuthResult } from "../DarkNet/effects/authentication";
import { GenericResponseMessage, ModelIds, ResponseCodeEnum } from "../DarkNet/Enums";

import { readSnapshot, resetForRestart, saveForRestart, SNAPSHOT_COUNT } from "./db";
import { validateSaveDataComplete } from "./save-validation";
import { isRestartPending } from "./save-gate";
import type { HeadlessServer, RunScriptOptions } from "./Server";
import { actions as serverActions } from "./actions/index";
import { resolveBuiFile, runBuiRnsCall } from "./bui";
import { isBuiArg, type BuiArg } from "../ui/BrowserUi/protocol";

/** Protocol events (PROTOCOL.md section 5). */
export type ProtocolEvent =
  | { type: "toast"; message: string; variant: string; duration: number | null }
  | { type: "alert"; message: string; origin?: string }
  | { type: "dialog"; message: string; origin?: string }
  | {
      type: "offlineProgress";
      timeOfflineMs: number;
      hackingIncome: number;
      hacknetProduction: number;
      reputation: number;
    }
  | { type: "fileChanged"; action: "write" | "delete"; hostname: string; filename: string }
  | { type: "scriptLog"; pid: number; filename: string; server: string; message: string }
  | { type: "scriptFinished"; pid: number }
  | { type: "navigate"; page: string; context?: Record<string, unknown>; origin?: string }
  | { type: "buiOpen"; hostname: string; filename: string; args?: BuiArg[]; origin?: string }
  | {
      type: "interaction";
      requestId: string;
      kind: "prompt";
      message: string;
      options?: { type?: string; choices?: string[] };
    };

export interface CommandRequest {
  cmdId: string;
  type: string;
  payload: Record<string, unknown>;
  baseVersion?: number;
  /** Gateway connection id of the originating client (WS only). Internal. */
  origin?: string;
}

export interface CommandOutcome {
  ok: boolean;
  result?: unknown;
  error?: string;
  /** True when the engine must exit right after the reply (import/restore/reset). */
  restart?: boolean;
}

export interface CommandDeps {
  server: HeadlessServer;
  enqueueEvent: (event: ProtocolEvent) => void;
  onCommandStart?: (command: CommandRequest) => void;
  onCommandEnd?: () => void;
  /** Resolve a pending interaction request. Returns false if unknown. */
  respondInteraction?: (requestId: string, response: unknown) => boolean;
}

function requireString(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`payload.${key} must be a non-empty string`);
  }
  return value;
}

function optionalNumber(payload: Record<string, unknown>, key: string): number | undefined {
  const value = payload[key];
  if (value === undefined) return undefined;
  const num = Number(value);
  if (!Number.isFinite(num)) throw new Error(`payload.${key} must be a finite number`);
  return num;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// ---------------------------------------------------------------------------
// Individual command implementations
// ---------------------------------------------------------------------------

/** Original terminal input: print the prompt line, hand off to the original
 * parser without awaiting timed actions (they complete asynchronously). */
function terminalExecute(payload: Record<string, unknown>): void {
  const command = requireString(payload, "command");
  // Reject before printing or touching the terminal while another timed
  // action is in progress. The running action is left untouched.
  if (Terminal.action !== null) {
    throw new Error("Terminal is busy: another command is still running");
  }
  Terminal.print(`[${Player.getCurrentServer().hostname} /${Terminal.cwd()}]> ${command}`);
  void Terminal.executeCommands(command).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[commands] terminal command failed: ${command}: ${message}`);
    AlertEvents.emit(message);
  });
}

function scriptRun(deps: CommandDeps, payload: Record<string, unknown>): { pid?: number; message?: string } {
  const hostname = requireString(payload, "hostname");
  const filename = requireString(payload, "filename");
  const args = (payload.args ?? []) as ScriptArg[];
  if (!Array.isArray(args)) throw new Error("payload.args must be an array");
  let ramOverride: number | undefined;
  if (payload.ramOverride !== undefined && payload.ramOverride !== null) {
    const raw = Number(payload.ramOverride);
    if (!Number.isFinite(raw)) throw new Error("payload.ramOverride must be a finite number");
    ramOverride = raw;
  }
  const options: RunScriptOptions = {
    threads: optionalNumber(payload, "threads"),
    temporary: payload.temporary === true,
    preventDuplicates: payload.preventDuplicates === true,
    ramOverride,
  };
  const result = deps.server.runScript(hostname, filename, args, options);
  if (!result.ok) throw new Error(result.message ?? "Failed to run script");
  return { pid: result.pid };
}

function scriptKill(deps: CommandDeps, payload: Record<string, unknown>): { killed: boolean } {
  const pid = optionalNumber(payload, "pid");
  if (pid === undefined || !Number.isInteger(pid) || pid <= 0) {
    throw new Error("payload.pid must be a positive integer");
  }
  const killed = deps.server.killScript(pid);
  return { killed };
}

function buiOpen(
  deps: CommandDeps,
  payload: Record<string, unknown>,
  origin?: string,
): { opened: true } {
  const hostname = requireString(payload, "hostname");
  const filename = requireString(payload, "filename");
  const binding = resolveBuiFile(hostname, filename);
  const rawArgs = payload.args ?? [];
  if (!Array.isArray(rawArgs) || rawArgs.length > 32 || !rawArgs.every(isBuiArg)) {
    throw new Error("payload.args must contain at most 32 strings, numbers or booleans");
  }
  deps.enqueueEvent({
    type: "buiOpen",
    hostname: binding.server.hostname,
    filename: binding.filename,
    args: rawArgs,
    origin,
  });
  return { opened: true };
}

function buiRns(payload: Record<string, unknown>): Promise<unknown> {
  return runBuiRnsCall(payload);
}

function fileWrite(deps: CommandDeps, payload: Record<string, unknown>): Promise<{ overwritten: boolean }> {
  const hostname = requireString(payload, "hostname");
  const filename = requireString(payload, "filename");
  const content = payload.content;
  if (typeof content !== "string") throw new Error("payload.content must be a string");
  const result = deps.server.writeFile(hostname, filename, content);
  deps.enqueueEvent({ type: "fileChanged", action: "write", hostname, filename });
  // Original editor behavior: optionally save the game after a file save.
  if (Settings.SaveGameOnFileSave) {
    return saveGame().then(() => result);
  }
  return Promise.resolve(result);
}

/** Resolve a player-provided path and ensure it has a script or text extension. */
function resolveContentFilePath(filename: string): ContentFilePath | null {
  const path = resolveFilePath(filename);
  if (!path) return null;
  if (hasScriptExtension(path)) return path;
  if (hasTextExtension(path)) return path;
  return null;
}

interface FileTransfer {
  sourceHostname: string;
  sourceFilename: string;
  targetHostname: string;
  targetFilename: string;
  sourceServer: BaseServer;
  targetServer: BaseServer;
  sourcePath: ContentFilePath;
  targetPath: ContentFilePath;
  sourceContent: string;
}

/**
 * Validate a file.copy / file.move request completely before any mutation:
 * required fields, both servers, both paths, and the existence of the source
 * content file.
 */
function prepareFileTransfer(payload: Record<string, unknown>): FileTransfer {
  const sourceHostname = requireString(payload, "sourceHostname");
  const sourceFilename = requireString(payload, "sourceFilename");
  const targetHostname = requireString(payload, "targetHostname");
  const targetFilename = requireString(payload, "targetFilename");
  const sourceServer = GetServer(sourceHostname);
  if (sourceServer === null) throw new Error(`找不到服务器：${sourceHostname}`);
  const targetServer = GetServer(targetHostname);
  if (targetServer === null) throw new Error(`找不到服务器：${targetHostname}`);
  const sourcePath = resolveContentFilePath(sourceFilename);
  if (!sourcePath) throw new Error(`无效的文件路径：${sourceFilename}`);
  const targetPath = resolveContentFilePath(targetFilename);
  if (!targetPath) throw new Error(`无效的目标文件路径：${targetFilename}`);
  if (sourceHostname === targetHostname && sourcePath === targetPath) {
    throw new Error("源文件与目标文件相同");
  }
  const sourceFile = sourceServer.getContentFile(sourcePath);
  if (sourceFile === null) throw new Error(`找不到文件：${sourceFilename}`);
  return {
    sourceHostname,
    sourceFilename,
    targetHostname,
    targetFilename,
    sourceServer,
    targetServer,
    sourcePath,
    targetPath,
    sourceContent: sourceFile.content,
  };
}

function fileCopy(
  deps: CommandDeps,
  payload: Record<string, unknown>,
): Promise<{ copied: true; overwritten: boolean }> {
  const transfer = prepareFileTransfer(payload);
  const { overwritten } = deps.server.writeFile(
    transfer.targetHostname,
    transfer.targetFilename,
    transfer.sourceContent,
  );
  deps.enqueueEvent({
    type: "fileChanged",
    action: "write",
    hostname: transfer.targetHostname,
    filename: transfer.targetFilename,
  });
  const result: { copied: true; overwritten: boolean } = { copied: true, overwritten };
  if (Settings.SaveGameOnFileSave) {
    return saveGame().then(() => result);
  }
  return Promise.resolve(result);
}

function fileMove(deps: CommandDeps, payload: Record<string, unknown>): Promise<{ moved: true; overwritten: boolean }> {
  const transfer = prepareFileTransfer(payload);
  if (hasScriptExtension(transfer.sourcePath) && transfer.sourceServer.isRunning(transfer.sourcePath)) {
    throw new Error("无法移动正在运行的脚本！");
  }
  const { overwritten } = deps.server.writeFile(
    transfer.targetHostname,
    transfer.targetFilename,
    transfer.sourceContent,
  );
  const removeStatus = transfer.sourceServer.removeFile(transfer.sourcePath);
  if (!removeStatus.res) {
    // Roll back the freshly created target when it did not overwrite an
    // existing file. An overwritten target cannot be restored, so surface the
    // original failure instead of hiding it.
    if (!overwritten) {
      try {
        transfer.targetServer.removeFile(transfer.targetPath);
      } catch {
        // Best-effort cleanup only.
      }
    }
    throw new Error(removeStatus.msg ?? `无法删除源文件：${transfer.sourceFilename}`);
  }
  deps.enqueueEvent({
    type: "fileChanged",
    action: "write",
    hostname: transfer.targetHostname,
    filename: transfer.targetFilename,
  });
  deps.enqueueEvent({
    type: "fileChanged",
    action: "delete",
    hostname: transfer.sourceHostname,
    filename: transfer.sourceFilename,
  });
  const result: { moved: true; overwritten: boolean } = { moved: true, overwritten };
  if (Settings.SaveGameOnFileSave) {
    return saveGame().then(() => result);
  }
  return Promise.resolve(result);
}

function fileDelete(deps: CommandDeps, payload: Record<string, unknown>): { deleted: boolean } {
  const hostname = requireString(payload, "hostname");
  const filename = requireString(payload, "filename");
  const server = GetServer(hostname);
  if (server === null) throw new Error(`Server not found: ${hostname}`);
  const path = resolveFilePath(filename);
  if (!path) throw new Error(`Invalid file path: ${filename}`);
  const status = server.removeFile(path);
  if (!status.res) throw new Error(status.msg ?? `Failed to delete ${filename}`);
  deps.enqueueEvent({ type: "fileChanged", action: "delete", hostname, filename });
  return { deleted: true };
}

// ---------------------------------------------------------------------------
// settings.update
// ---------------------------------------------------------------------------

function cloneSettingValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => cloneSettingValue(entry));
  if (isPlainObject(value)) {
    const clone: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) clone[key] = cloneSettingValue(entry);
    return clone;
  }
  return value;
}

function mergeSettingObject(target: Record<string, unknown>, value: unknown, label: string): void {
  if (!isPlainObject(value)) throw new Error(`Setting ${label} expects an object value`);
  for (const [key, newValue] of Object.entries(value)) {
    if (!Object.hasOwn(target, key)) throw new Error(`Unknown setting key: ${label}.${key}`);
    const current = target[key];
    if (isPlainObject(current)) {
      mergeSettingObject(current, newValue, `${label}.${key}`);
    } else if (Array.isArray(current)) {
      if (!Array.isArray(newValue)) throw new Error(`Setting ${label}.${key} expects an array value`);
      target[key] = cloneSettingValue(newValue);
    } else if (typeof current !== typeof newValue) {
      throw new Error(`Setting ${label}.${key} type mismatch: expected ${typeof current}, got ${typeof newValue}`);
    } else {
      target[key] = newValue;
    }
  }
}

/**
 * Validate the full update (including nested path traversal and object merge)
 * on a clone first, then apply it with a single assignment. A validation
 * failure never leaves partial modifications behind.
 */
function settingsUpdate(payload: Record<string, unknown>): { updated: string } {
  const key = requireString(payload, "key");
  if (!Object.hasOwn(Settings, key)) throw new Error(`Unknown setting: ${key}`);
  const value = payload.value;
  const settingsRecord = Settings as unknown as Record<string, unknown>;

  const segments = payload.path;
  if (segments === undefined) {
    const current = settingsRecord[key];
    if (isPlainObject(current)) {
      const next = cloneSettingValue(current) as Record<string, unknown>;
      mergeSettingObject(next, value, key);
      settingsRecord[key] = next;
    } else if (Array.isArray(current)) {
      if (!Array.isArray(value)) throw new Error(`Setting ${key} expects an array value`);
      settingsRecord[key] = cloneSettingValue(value);
    } else {
      if (typeof current !== typeof value) {
        throw new Error(`Setting ${key} type mismatch: expected ${typeof current}, got ${typeof value}`);
      }
      settingsRecord[key] = value;
    }
    return { updated: key };
  }

  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error("payload.path must be a non-empty array of keys");
  }
  let container: Record<string, unknown> = settingsRecord;
  let targetKey: string | number = key;
  let node: unknown = container[key];
  const walked: string[] = [key];
  for (const segment of segments) {
    if (typeof segment !== "string" && typeof segment !== "number") {
      throw new Error("payload.path segments must be strings or numeric indices");
    }
    if (node === null || typeof node !== "object" || Array.isArray(node)) {
      throw new Error(`Setting ${walked.join(".")} is not an object; cannot descend into ${String(segment)}`);
    }
    const record = node as Record<string, unknown>;
    if (!Object.hasOwn(record, String(segment))) {
      throw new Error(`Unknown setting key: ${[...walked, String(segment)].join(".")}`);
    }
    container = record;
    targetKey = segment;
    node = record[String(segment)];
    walked.push(String(segment));
  }
  const current = container[targetKey];
  const label = walked.join(".");
  if (isPlainObject(current)) {
    const next = cloneSettingValue(current) as Record<string, unknown>;
    mergeSettingObject(next, value, label);
    container[targetKey] = next;
  } else if (Array.isArray(current)) {
    if (!Array.isArray(value)) throw new Error(`Setting ${label} expects an array value`);
    container[targetKey] = cloneSettingValue(value);
  } else {
    if (typeof current !== typeof value) {
      throw new Error(`Setting ${label} type mismatch: expected ${typeof current}, got ${typeof value}`);
    }
    container[targetKey] = value;
  }
  return { updated: label };
}

// ---------------------------------------------------------------------------
// game.import / restore / export / reset
// ---------------------------------------------------------------------------

/** Build official SaveData from an import payload (PROTOCOL.md section 4). */
async function buildSaveDataFromImportPayload(payload: Record<string, unknown>): Promise<SaveData> {
  const saveBase64 = payload.saveBase64;
  const saveText = payload.saveText;
  if (typeof saveBase64 === "string" && saveBase64.length > 0) {
    const bytes = Buffer.from(saveBase64, "base64");
    if (bytes.length === 0) throw new Error("payload.saveBase64 is not valid base64");
    if (payload.binary === true || (bytes[0] === 0x1f && bytes[1] === 0x8b)) {
      return new Uint8Array(bytes);
    }
    const text = bytes.toString("utf8");
    if (text.startsWith(`{"ctor"`)) return encodeJsonSaveString(text);
    return text; // official base64-encoded save string
  }
  if (typeof saveText === "string" && saveText.length > 0) {
    if (saveText.startsWith(`{"ctor"`)) return encodeJsonSaveString(saveText);
    return saveText; // assume official base64-encoded save string
  }
  throw new Error("game.import requires payload.saveBase64 or payload.saveText");
}

async function gameImport(payload: Record<string, unknown>): Promise<{ imported: true }> {
  const saveData = await buildSaveDataFromImportPayload(payload);
  // Validate with the same complete checks as startup before touching disk.
  await validateSaveDataComplete(saveData);
  // Single exclusive switch: the previous current save becomes snapshot 1,
  // the imported save replaces current atomically, and the restart barrier
  // rejects all further saves/commands. Failure keeps the old current save.
  await saveForRestart(saveData);
  return { imported: true };
}

async function gameRestoreSnapshot(payload: Record<string, unknown>): Promise<{ restored: number }> {
  const index = optionalNumber(payload, "index");
  if (index === undefined || !Number.isInteger(index) || index < 1 || index > SNAPSHOT_COUNT) {
    throw new Error(`payload.index must be an integer 1..${SNAPSHOT_COUNT}`);
  }
  const snapshot = await readSnapshot(index);
  if (snapshot === undefined) throw new Error(`No snapshot #${index} available.`);
  await validateSaveDataComplete(snapshot);
  // The snapshot bytes are read before the switch; saveForRestart rotates the
  // previous current save into snapshot 1 and atomically writes this snapshot
  // as the new current save in one exclusive write lock.
  await saveForRestart(snapshot);
  return { restored: index };
}

async function gameReset(): Promise<{ reset: true }> {
  // Serialize the current in-memory game and reset in one exclusive switch:
  // the latest state is stored as snapshot 1, the old rollback chain shifts
  // down, the reset marker is written and the current save is removed. On
  // failure the current save remains untouched and the restart barrier is not
  // entered. A fresh engine then starts a new game.
  const saveData = await getSaveData();
  await resetForRestart(saveData);
  return { reset: true };
}

async function exportSavePayload(): Promise<{
  binary: boolean;
  saveBase64: string;
  fileName: string;
  playerIdentifier: string;
}> {
  const save = await getSaveData();
  const fileName = getSaveFileName();
  const binary = save instanceof Uint8Array;
  const saveBase64 = binary ? Buffer.from(save).toString("base64") : save;
  return { binary, saveBase64, fileName, playerIdentifier: Player.identifier };
}

// ---------------------------------------------------------------------------
// darknet.authenticate
// ---------------------------------------------------------------------------

/**
 * Authenticate against a darknet server from the UI prompt. The raw server
 * password never leaves the engine; only the public auth result and the
 * derived response timing are returned. The FIFO guarantees a single writer.
 */
function darknetAuthenticate(payload: Record<string, unknown>): {
  result: {
    success: boolean;
    code: number;
    message: string;
  };
  responseTime: number;
} {
  const hostname = requireString(payload, "hostname");
  const passwordAttempted = typeof payload.password === "string" ? payload.password : "";
  if (!hasDarknetAccess()) throw new Error("Darknet access is required");
  const server = GetServer(hostname);
  if (!server || !(server instanceof DarknetServer)) throw new Error(`Not a darknet server: ${hostname}`);
  if (server.hasAdminRights) {
    return {
      result: { success: true, code: ResponseCodeEnum.Success, message: GenericResponseMessage.Success },
      responseTime: 0,
    };
  }
  const sharedChars =
    server.modelId === ModelIds.TimingAttack ? getSharedChars(server.password, passwordAttempted) : 0;
  const responseTime = 500 + sharedChars * 150;
  const auth = getAuthResult(server, passwordAttempted, 2, responseTime);
  return { result: auth.result, responseTime };
}

// ---------------------------------------------------------------------------
// FIFO dispatch
// ---------------------------------------------------------------------------

function dispatchCommand(deps: CommandDeps, command: CommandRequest): Promise<CommandOutcome> {
  switch (command.type) {
    case "terminal.execute":
      terminalExecute(command.payload);
      return Promise.resolve({ ok: true, result: { executed: true } });
    case "terminal.clear":
      Terminal.clear();
      return Promise.resolve({ ok: true, result: { cleared: true } });
    case "script.run":
      return Promise.resolve({ ok: true, result: scriptRun(deps, command.payload) });
    case "script.kill":
      return Promise.resolve({ ok: true, result: scriptKill(deps, command.payload) });
    case "bui.open":
      return Promise.resolve({ ok: true, result: buiOpen(deps, command.payload, command.origin) });
    case "bui.rns":
      return buiRns(command.payload).then((result) => ({ ok: true, result }));
    case "file.write":
      return fileWrite(deps, command.payload).then((result) => ({ ok: true, result }));
    case "file.copy":
      return fileCopy(deps, command.payload).then((result) => ({ ok: true, result }));
    case "file.move":
      return fileMove(deps, command.payload).then((result) => ({ ok: true, result }));
    case "file.delete":
      return Promise.resolve({ ok: true, result: fileDelete(deps, command.payload) });
    case "settings.update":
      return Promise.resolve({ ok: true, result: settingsUpdate(command.payload) });
    case "game.import":
      return gameImport(command.payload).then((result) => ({
        ok: true,
        result: { ...result, restarting: true },
        restart: true,
      }));
    case "game.restoreSnapshot":
      return gameRestoreSnapshot(command.payload).then((result) => ({
        ok: true,
        result: { ...result, restarting: true },
        restart: true,
      }));
    case "game.export":
      return exportSavePayload().then((result) => ({ ok: true, result }));
    case "game.saveNow": {
      const emitToast = command.payload.emitToast !== false;
      return deps.server.saveNow(emitToast).then(() => ({ ok: true, result: { saved: true } }));
    }
    case "game.reset":
      return gameReset().then((result) => ({
        ok: true,
        result: { ...result, restarting: true },
        restart: true,
      }));
    case "darknet.authenticate":
      return Promise.resolve({ ok: true, result: darknetAuthenticate(command.payload) });
    case "script.respond": {
      const requestId = requireString(command.payload, "requestId");
      const responded = deps.respondInteraction?.(requestId, command.payload.response) === true;
      return Promise.resolve(
        responded
          ? { ok: true, result: { responded: true } }
          : { ok: false, error: `No pending interaction request: ${requestId}` },
      );
    }
    case "action": {
      const name = requireString(command.payload, "name");
      const handler = serverActions[name];
      if (!handler) {
        return Promise.resolve({ ok: false, error: `Unknown action: ${name}` });
      }
      const rawArgs = command.payload.args;
      if (rawArgs !== undefined && !Array.isArray(rawArgs)) {
        return Promise.resolve({ ok: false, error: "payload.args must be an array" });
      }
      const args = (rawArgs ?? []) as unknown[];
      return Promise.resolve()
        .then(() => handler(...args))
        .then((result) => ({ ok: true, result }));
    }
    default:
      return Promise.resolve({ ok: false, error: `Unknown command type: ${command.type}` });
  }
}

export interface CommandReply {
  cmdId: string;
  ok: boolean;
  result?: unknown;
  error?: string;
  restart?: boolean;
}

/**
 * Create the FIFO command runner. Every execution is serialized through a
 * promise chain; a failing command never breaks the chain and always
 * resolves to a reply.
 */
export function createCommandRunner(
  deps: CommandDeps,
): ((command: CommandRequest) => Promise<CommandReply>) & { queueLength(): number } {
  let chain: Promise<unknown> = Promise.resolve();
  let pending = 0;

  const run = (command: CommandRequest): Promise<CommandReply> => {
    pending++;
    const execution = chain.then((): Promise<CommandOutcome> | CommandOutcome => {
      if (isRestartPending()) {
        // Restart barrier: once a switch succeeded no further command may
        // run on the old engine (especially checkpoints / saves).
        return { ok: false, error: "Engine is restarting after a save switch; command rejected" };
      }
      try {
        deps.onCommandStart?.(command);
        return dispatchCommand(deps, command);
      } catch (error) {
        // Synchronous validation errors.
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    });
    chain = execution.then(
      () => {
        deps.onCommandEnd?.();
        return undefined;
      },
      () => {
        deps.onCommandEnd?.();
        return undefined;
      },
    );
    return execution
      .then(
        (outcome: CommandOutcome) => ({
          cmdId: command.cmdId,
          ok: outcome.ok,
          result: outcome.result,
          error: outcome.error,
          restart: outcome.restart,
        }),
        (error: unknown) => ({
          cmdId: command.cmdId,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }),
      )
      .finally(() => {
        pending--;
      }) as Promise<CommandReply>;
  };

  return Object.assign(run, {
    queueLength: () => pending,
  });
}
