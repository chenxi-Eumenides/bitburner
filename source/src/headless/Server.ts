/**
 * Headless engine boundary (DESIGN.md section 4, phase 0).
 *
 * Wraps the original Engine / SaveObject / Netscript stack behind a small
 * API surface so the phase-1 IPC gateway (and CLI tools) can drive the game
 * without touching game logic:
 *
 *   const server = createHeadlessServer();
 *   await server.start();
 *   await server.executeCommand("run foo.js");
 *   server.getState();
 *   await server.exportSave();
 *   await server.stop();
 *
 * Everything here reuses the original modules; no game behavior is changed.
 */

import { Engine } from "../engine";
import { Player } from "@player";
import { CONSTANTS } from "../Constants";
import { GetAllServers, GetServer } from "../Server/AllServers";
import { workerScripts } from "../Netscript/WorkerScripts";
import { killWorkerScriptByPid } from "../Netscript/killWorkerScript";
import { createRunningScriptInstance, startWorkerScript } from "../NetscriptWorker";
import { saveGame, getSaveData, getSaveFileName } from "../SaveObject";
import { Terminal } from "../Terminal";
import { iTutorialEnd } from "../InteractiveTutorial";
import { resolveScriptFilePath } from "../Paths/ScriptFilePath";
import { resolveTextFilePath } from "../Paths/TextFilePath";
import { SnackbarEvents } from "../ui/React/Snackbar";
import { AlertEvents } from "../ui/React/AlertManager";
import { TerminalEvents } from "../Terminal/TerminalEvents";
import { UIEventEmitter, UIEventType } from "../ui/UIEventEmitter";
import type { ScriptArg } from "@nsdefs";
import type { PositiveInteger, SaveData } from "../types";
import type { WorkerScript } from "../Netscript/WorkerScript";

import { load as loadSaveFromDisk } from "./db";
import { isSaveGateClosed } from "./save-gate";
import { validateSaveDataComplete } from "./save-validation";
import { ServerEvents } from "./events";
import { installHeadlessRouter } from "./router";
import { reactNodeToText } from "./view";
import { RamCostConstants } from "../Netscript/RamCostGenerator";
import { roundToTwo } from "../utils/helpers/roundToTwo";
import { scriptKey } from "../utils/helpers/scriptKey";
import { getDialogOrigin } from "../utils/dialogOrigin";

export interface HeadlessStartOptions {
  /**
   * Load this SaveData instead of the file on disk (e.g. a snapshot restore).
   * Omit to use the server save file; if neither exists a new game starts.
   */
  saveData?: unknown;
  /** Restore running scripts like the original "?noscript" URL parameter. */
  skipScriptLoad?: boolean;
  /** Interval (ms) for periodic checkpoints via saveGame(false). 0 disables. Default 5000. */
  checkpointMs?: number;
  /** Interval (ms) for pumping script/terminal logs to console + events. 0 disables. Default 1000. */
  logPumpMs?: number;
}

export interface RunScriptOptions {
  threads?: number;
  temporary?: boolean;
  preventDuplicates?: boolean;
  ramOverride?: number | null;
}

export interface HeadlessState {
  running: boolean;
  version: string;
  loadedFromSave: boolean;
  player: {
    bitNodeN: number;
    money: number;
    hacking: number;
    totalPlaytime: number;
    playtimeSinceLastAug: number;
    lastUpdate: number;
    lastSave: number;
    currentWork: string | null;
  };
  servers: Array<{
    hostname: string;
    ramUsed: number;
    maxRam: number;
    scriptCount: number;
    runningScriptCount: number;
  }>;
  scripts: Array<{
    pid: number;
    filename: string;
    server: string;
    threads: number;
    onlineRunningTime: number;
    onlineMoneyMade: number;
    onlineExpGained: number;
  }>;
}

export interface CommandResult {
  ok: boolean;
  error?: string;
}

const DEFAULT_CHECKPOINT_MS = 5000;
const DEFAULT_LOG_PUMP_MS = 250;
/** Upper bound for script threads accepted through the command API (int32). */
export const MAX_SCRIPT_THREADS = 2_147_483_647;

export class HeadlessServer {
  private started = false;
  private loadedFromSave = false;
  private checkpointTimer: NodeJS.Timeout | null = null;
  private logPumpTimer: NodeJS.Timeout | null = null;
  private logPumpUnsubscribes: Array<() => void> = [];
  private logDrainInstalled = false;
  private readonly scriptLogIndex = new Map<number, number>();
  private terminalOutputCount = 0;

  /**
   * Load a save (or start a new game), settle offline progress via the
   * original Engine.load, then restore running scripts exactly like the
   * browser does when its UI finishes loading.
   */
  async start(options: HeadlessStartOptions = {}): Promise<void> {
    if (this.started) throw new Error("HeadlessServer is already started.");
    installHeadlessRouter();
    const checkpointMs = options.checkpointMs ?? DEFAULT_CHECKPOINT_MS;
    const logPumpMs = options.logPumpMs ?? DEFAULT_LOG_PUMP_MS;

    const saveData =
      options.saveData !== undefined ? options.saveData : await loadSaveFromDisk(/* skipCheckingLoadedData */ false);
    if (saveData !== undefined) {
      // Same complete validation as game.import: reject corrupt/incomplete
      // saves before Engine.load would silently fall back to a new game.
      await validateSaveDataComplete(saveData as SaveData);
    }
    this.loadedFromSave = saveData !== undefined;

    // Original semantics: LoadingScreen -> Engine.load(saveData). Offline
    // progress is settled inside; Engine.start() launches the 200ms loop.
    await Engine.load(saveData === undefined ? undefined : (saveData as SaveData));

    // The browser emits MainUILoaded once GameRoot mounts; loadAllRunningScripts
    // (subscribed during Engine.load) then restores every saved/autoexec script.
    // Headless has no window, so emit it directly after the engine is up.
    const previousHref = (globalThis as { location?: { href: string } }).location?.href;
    if (options.skipScriptLoad && previousHref !== undefined) {
      (globalThis as { location: { href: string } }).location.href = `${previousHref}${previousHref.includes("?") ? "&" : "?"}noscript`;
    }
    UIEventEmitter.emit(UIEventType.MainUILoaded);

    this.installEventForwarders();
    this.installLogDrain();
    if (logPumpMs > 0) {
      this.logPumpTimer = setInterval(() => this.pumpLogs(), logPumpMs);
    }
    if (checkpointMs > 0) {
      this.checkpointTimer = setInterval(() => {
        if (isSaveGateClosed()) return;
        saveGame(false).catch((error) => console.error("[headless] checkpoint save failed:", error));
      }, checkpointMs);
    }

    this.started = true;
  }

  /** Whether the last start() resumed from an existing save. */
  wasLoadedFromSave(): boolean {
    return this.loadedFromSave;
  }

  /** Original terminal semantics: `run`, `nano`, `kill`, `wget`... run in order. */
  async executeCommand(command: string): Promise<CommandResult> {
    try {
      await Terminal.executeCommands(command);
      // Flush any logs the command's scripts produced before their worker
      // scripts disappear from the pool (short-lived scripts).
      this.pumpLogs();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Write a script or text file on any server (original BaseServer logic). */
  writeFile(hostname: string, filename: string, content: string): { overwritten: boolean } {
    const server = GetServer(hostname);
    if (server === null) throw new Error(`Server not found: ${hostname}`);
    const scriptPath = resolveScriptFilePath(filename);
    if (scriptPath) return server.writeToContentFile(scriptPath, content);
    const textPath = resolveTextFilePath(filename);
    if (textPath) return server.writeToContentFile(textPath, content);
    throw new Error(`Invalid file path: ${filename}`);
  }

  /** Start a script (original RunningScript/WorkerScript path, RAM checks included). */
  runScript(
    hostname: string,
    filename: string,
    args: ScriptArg[] = [],
    options: RunScriptOptions = {},
  ): { ok: boolean; pid?: number; message?: string } {
    const server = GetServer(hostname);
    if (server === null) return { ok: false, message: `Server not found: ${hostname}` };
    const scriptPath = resolveScriptFilePath(filename);
    if (!scriptPath) return { ok: false, message: `Invalid script path: ${filename}` };
    const threads = options.threads ?? 1;
    if (
      typeof threads !== "number" ||
      !Number.isInteger(threads) ||
      threads <= 0 ||
      threads > MAX_SCRIPT_THREADS
    ) {
      return {
        ok: false,
        message: `threads must be a positive integer between 1 and ${MAX_SCRIPT_THREADS}, was ${String(threads)}`,
      };
    }
    let ramOverride: number | undefined;
    if (options.ramOverride !== undefined && options.ramOverride !== null) {
      const rawRamOverride = options.ramOverride;
      if (typeof rawRamOverride !== "number" || !Number.isFinite(rawRamOverride)) {
        return { ok: false, message: `ramOverride must be a finite number, was ${String(rawRamOverride)}` };
      }
      if (rawRamOverride < RamCostConstants.Base) {
        return {
          ok: false,
          message: `ramOverride must be >= baseCost (${RamCostConstants.Base}), was ${rawRamOverride}`,
        };
      }
      ramOverride = roundToTwo(rawRamOverride);
    }
    const runOpts = {
      threads: threads as PositiveInteger,
      temporary: options.temporary ?? false,
      preventDuplicates: options.preventDuplicates ?? false,
      ramOverride,
    };
    const result = createRunningScriptInstance(server, scriptPath, runOpts, args);
    if (!result.success) return { ok: false, message: result.message };
    // Original preventDuplicates behavior (NetscriptWorker.runScriptFromScript):
    // checked after the script instance / RAM validation, before starting.
    if (runOpts.preventDuplicates) {
      const existing = server.runningScriptMap.get(scriptKey(scriptPath, args));
      if (existing !== undefined && existing.size > 0) {
        return { ok: false, message: `'${scriptPath}' is already running on '${server.hostname}'` };
      }
    }
    // createRunningScriptInstance validates RAM with runOpts.threads but does
    // not mutate RunningScript.threads (the Netscript run() path assigns it
    // separately). Apply it here so script.run/-t and the Run button actually
    // start the requested number of threads / RAM usage.
    result.runningScript.threads = runOpts.threads;
    const pid = startWorkerScript(result.runningScript, server);
    return pid > 0 ? { ok: true, pid } : { ok: false, message: "Failed to start worker script." };
  }

  /** Kill a running script by pid (original killWorkerScript cleanup). */
  killScript(pid: number): boolean {
    return killWorkerScriptByPid(pid);
  }

  /**
   * Equivalent of clicking "Exit Tutorial": new games start with the original
   * interactive tutorial, which restricts terminal commands. Headless servers
   * should end it once after a fresh start.
   */
  endTutorial(): void {
    iTutorialEnd();
  }

  /** Serialize official SaveData without side effects (no export bonus). */
  async exportSave(): Promise<{ save: unknown; fileName: string }> {
    return { save: await getSaveData(), fileName: getSaveFileName() };
  }

  /** Force a save now. emitToast=true mirrors the in-game manual save. */
  async saveNow(emitToast = false): Promise<void> {
    await saveGame(emitToast);
  }

  /** Snapshot of the important game state for gateways/tools. */
  getState(): HeadlessState {
    const servers = GetAllServers(true).map((server) => {
      let runningScriptCount = 0;
      for (const byPid of server.runningScriptMap.values()) runningScriptCount += byPid.size;
      return {
        hostname: server.hostname,
        ramUsed: server.ramUsed,
        maxRam: server.maxRam,
        scriptCount: server.scripts.size,
        runningScriptCount,
      };
    });
    const scripts = [...workerScripts.entries()].map(([pid, ws]) => ({
      pid,
      filename: String(ws.scriptRef.filename),
      server: ws.hostname,
      threads: ws.scriptRef.threads,
      onlineRunningTime: ws.scriptRef.onlineRunningTime,
      onlineMoneyMade: ws.scriptRef.onlineMoneyMade,
      onlineExpGained: ws.scriptRef.onlineExpGained,
    }));
    return {
      running: Engine.isRunning,
      version: CONSTANTS.VersionString,
      loadedFromSave: this.loadedFromSave,
      player: {
        bitNodeN: Player.bitNodeN,
        money: Player.money,
        hacking: Player.skills.hacking,
        totalPlaytime: Player.totalPlaytime,
        playtimeSinceLastAug: Player.playtimeSinceLastAug,
        lastUpdate: Player.lastUpdate,
        lastSave: Player.lastSave,
        currentWork: Player.currentWork === null ? null : String(Player.currentWork.type),
      },
      servers,
      scripts,
    };
  }

  /** Subscribe to structured engine events (see events.ts). */
  onEvent(callback: (event: Parameters<typeof ServerEvents.emit>[0]) => void): () => void {
    return ServerEvents.subscribe(callback);
  }

  /** Save, stop the loop and timers. The engine stays loaded in memory. */
  async stop(): Promise<void> {
    if (!this.started) return;
    // Restart barrier: never write over the switched save / recreate a reset
    // save from the old engine. Still drain/dispose cleanly.
    if (!isSaveGateClosed()) {
      try {
        await saveGame(false);
      } catch (error) {
        console.error("[headless] final save failed:", error);
      }
    }
    this.dispose();
  }

  /**
   * Stop the loop and timers WITHOUT saving. Used when the on-disk save must
   * not be touched (import/restore/reset restart the process right after).
   */
  dispose(): void {
    if (!this.started) return;
    this.teardownTimers();
    Engine.stop();
    this.started = false;
  }

  private installEventForwarders(): void {
    // Toasts (string or React node) -> console + structured event with
    // readable text and a lowercase variant (PROTOCOL.md section 5).
    this.logPumpUnsubscribes.push(
      SnackbarEvents.subscribe((message, variant, duration) => {
        const text = reactNodeToText(message);
        console.log(`[toast:${String(variant)}] ${text}`);
        ServerEvents.emit({ type: "toast", message: text, variant: String(variant).toLowerCase(), duration });
      }),
    );
    // Modal alerts / dialog boxes (both arrive on AlertEvents; dialogBoxCreate
    // always wraps its payload in a React element). React nodes become text.
    this.logPumpUnsubscribes.push(
      AlertEvents.subscribe((message) => {
        const text = reactNodeToText(message);
        const origin = getDialogOrigin();
        console.log(`[alert] ${text}`);
        ServerEvents.emit(
          typeof message === "string" ? { type: "alert", message: text, origin } : { type: "dialog", message: text, origin },
        );
      }),
    );
  }

  /** Forward new script logs + terminal lines to console and ServerEvents. */
  private pumpLogs(): void {
    for (const [pid, ws] of workerScripts) {
      this.drainScriptLogs(pid, ws);
    }
    // Drop log cursors for scripts that are no longer running.
    for (const pid of this.scriptLogIndex.keys()) {
      if (!workerScripts.has(pid)) this.scriptLogIndex.delete(pid);
    }

    const history = Terminal.outputHistory;
    if (history.length !== this.terminalOutputCount) {
      const startIndex = history.length > this.terminalOutputCount ? this.terminalOutputCount : 0;
      for (let index = Math.min(startIndex, history.length); index < history.length; index++) {
        const item = history[index];
        const maybeText = (item as { text?: unknown }).text;
        const text = typeof maybeText === "string" ? maybeText : "[output]";
        const color = String((item as { color?: unknown }).color ?? "primary");
        console.log(`[terminal] ${text}`);
        ServerEvents.emit({ type: "terminalOutput", text, color });
      }
      this.terminalOutputCount = history.length;
    }
  }

  /**
   * Race-free final log flush: the original code kills (and removes) worker
   * scripts before writing their last log lines ("Script finished running" /
   * crash report). Wrapping the pool's delete() lets us drain those lines at
   * the exact moment a script exits. Headless-only plumbing; game logic is
   * untouched.
   */
  private installLogDrain(): void {
    if (this.logDrainInstalled) return;
    this.logDrainInstalled = true;
    const originalDelete = workerScripts.delete.bind(workerScripts);
    workerScripts.delete = (pid: number): boolean => {
      const ws = workerScripts.get(pid);
      if (ws) {
        this.drainScriptLogs(pid, ws);
        ServerEvents.emit({ type: "scriptFinished", pid });
      }
      this.scriptLogIndex.delete(pid);
      return originalDelete(pid);
    };
  }

  /** Emit all log lines of one script that have not been forwarded yet. */
  private drainScriptLogs(pid: number, ws: WorkerScript): void {
    const logs = ws.scriptRef.logs;
    const lastCount = this.scriptLogIndex.get(pid) ?? 0;
    const logUpdated = ws.scriptRef.logUpd;
    if (logs.length === lastCount && !logUpdated) return;
    if (lastCount === 0 && !logUpdated && logs.length > 0) {
      // Pre-existing log lines that this session did not produce (restored
      // state): mark as seen without forwarding them as fresh events.
      this.scriptLogIndex.set(pid, logs.length);
      return;
    }
    // Logs can shift (capacity limit) or reset (script restart).
    let startIndex: number;
    if (logs.length > lastCount) {
      startIndex = lastCount; // normal appends
    } else if (logs.length === lastCount && logUpdated) {
      startIndex = Math.max(0, logs.length - 1); // shift+append at capacity: the newest line is last
    } else {
      startIndex = 0; // shrink/reset: print everything that is left
    }
    ws.scriptRef.logUpd = false;
    for (let index = startIndex; index < logs.length; index++) {
      const line = String(logs[index]);
      console.log(`[${ws.scriptRef.filename}:${pid}] ${line}`);
      ServerEvents.emit({
        type: "scriptLog",
        pid,
        filename: String(ws.scriptRef.filename),
        server: ws.hostname,
        message: line,
      });
    }
    this.scriptLogIndex.set(pid, logs.length);
  }

  private teardownTimers(): void {
    if (this.checkpointTimer !== null) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = null;
    }
    if (this.logPumpTimer !== null) {
      clearInterval(this.logPumpTimer);
      this.logPumpTimer = null;
    }
    for (const unsubscribe of this.logPumpUnsubscribes) unsubscribe();
    this.logPumpUnsubscribes = [];
    // Clear the cached log counts so a restart of the same process re-pumps cleanly.
    this.scriptLogIndex.clear();
    this.terminalOutputCount = Terminal.outputHistory.length;
  }
}

export function createHeadlessServer(): HeadlessServer {
  return new HeadlessServer();
}
