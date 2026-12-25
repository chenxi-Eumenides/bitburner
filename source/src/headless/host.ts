/**
 * Phase-1 engine host (PROTOCOL.md sections 1 and 3).
 *
 * Wraps the headless engine with the IPC-facing API used by
 * source/src/gateway/engine-host.mjs:
 *
 *   const host = createEngineHost({ session, send: (m) => process.send(m) });
 *   process.on("message", (m) => host.handleMessage(m));
 *   await host.start(); // boots the engine, sends { kind: "ready", ... }
 *
 * - ViewSnapshot sync: ~250ms poll -> JSON Patch subset + one-shot events
 *   ({ kind: "sync", session, version, patches, events, snapshot: null }).
 * - Requests: ping / getSnapshot / getStatus / exportSave / listSnapshots /
 *   command (single FIFO queue).
 * - Import/restore/reset replies then exit (~100ms delay) so the gateway
 *   restarts the engine with the freshly written save.
 */

import { CONSTANTS } from "../Constants";
import { PromptEvent } from "../ui/React/PromptManager";
import { Engine } from "../engine";
import { Player } from "@player";
import { getSaveFileName } from "../SaveObject";

import { listSnapshots } from "./db";
import { isRestartPending as isSaveRestartPending } from "./save-gate";
import { ServerEvents, type ServerEvent } from "./events";
import {
  createCommandRunner,
  type CommandRequest,
  type ProtocolEvent,
} from "./commands";
import type { HeadlessServer } from "./Server";
import { createHeadlessServer } from "./Server";
import { captureViewSnapshot, type ViewSnapshot } from "./view";
import { diffSnapshot, type Patch } from "./sync";
import { runPublicQuery } from "./public/queries";
import { setDialogOrigin } from "../utils/dialogOrigin";

export interface EngineHostOptions {
  /** Transport for engine->gateway messages (usually process.send). */
  send?: (message: unknown) => void;
  /** Unique id for this engine run; gateway resets mirrors on change. */
  session: string;
  /** Sync poll interval in ms (default 250, 0 disables periodic sync). */
  syncIntervalMs?: number;
  /** Checkpoint interval in ms (default 5000, 0 disables). Routed through
   * the command FIFO so saves never interleave with import/restore. */
  checkpointMs?: number;
  /** Script/terminal log pump interval in ms (default 250, 0 disables). */
  logPumpMs?: number;
}

interface IpcRequest {
  kind?: string;
  id?: string | number;
  method?: string;
  params?: unknown;
}

interface CommandParams {
  cmdId?: string;
  type?: string;
  payload?: Record<string, unknown>;
  baseVersion?: number;
  includeSnapshot?: boolean;
  origin?: string;
}

const DEFAULT_SYNC_INTERVAL_MS = 250;
const DEFAULT_CHECKPOINT_MS = 5000;
const DEFAULT_LOG_PUMP_MS = 250;
const RESTART_EXIT_DELAY_MS = 100;

export class EngineHost {
  private readonly send: (message: unknown) => void;
  readonly session: string;
  private readonly syncIntervalMs: number;
  private readonly checkpointMs: number;
  private readonly logPumpMs: number;

  private server: HeadlessServer | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private checkpointTimer: NodeJS.Timeout | null = null;
  private unsubscribeEvents: (() => void) | null = null;

  private version = 0;
  private lastSnapshot: ViewSnapshot | null = null;
  private readonly eventQueue: ProtocolEvent[] = [];
  private runner: ReturnType<typeof createCommandRunner> | null = null;
  private currentOrigin: string | undefined = undefined;
  private checkpointCounter = 0;
  private restartScheduled = false;
  private stopped = false;
  private checkpointErrors = 0;
  private interactionSeq = 0;
  private readonly pendingInteractions = new Map<
    string,
    { resolve: (value: boolean | string) => void; timer: NodeJS.Timeout }
  >();

  constructor(options: EngineHostOptions) {
    this.send = options.send ?? (() => undefined);
    this.session = options.session;
    this.syncIntervalMs = options.syncIntervalMs ?? DEFAULT_SYNC_INTERVAL_MS;
    this.checkpointMs = options.checkpointMs ?? DEFAULT_CHECKPOINT_MS;
    this.logPumpMs = options.logPumpMs ?? DEFAULT_LOG_PUMP_MS;
    // Subscribe before start(): events fired while the engine boots (e.g.
    // offlineProgress from Engine.load) must reach the first sync messages.
    this.unsubscribeEvents = ServerEvents.subscribe((event: ServerEvent) => this.onServerEvent(event));
    this.unsubscribeEvents = this.combineUnsubscribers(
      this.unsubscribeEvents,
      PromptEvent.subscribe((prompt) => this.onPromptEvent(prompt)),
    );
  }

  private combineUnsubscribers(...unsubs: Array<() => void>): () => void {
    return () => {
      for (const unsubscribe of unsubs) {
        try {
          unsubscribe();
        } catch {
          /* ignore */
        }
      }
    };
  }

  private onPromptEvent(prompt: {
    txt: string;
    options?: { type?: string; choices?: string[] };
    resolve: (value: boolean | string) => void;
  }): void {
    const requestId = `prompt-${++this.interactionSeq}`;
    const rawOptions = prompt.options ?? {};
    const options = {
      type: typeof rawOptions.type === "string" ? rawOptions.type : undefined,
      choices: Array.isArray(rawOptions.choices) ? rawOptions.choices.map((c) => String(c)) : undefined,
    };
    const timer = setTimeout(() => {
      const pending = this.pendingInteractions.get(requestId);
      if (!pending) return;
      this.pendingInteractions.delete(requestId);
      // No client answered: original PromptManager default is "" for
      // text/select prompts and false for boolean prompts.
      pending.resolve(options.type === "text" || options.type === "select" ? "" : false);
    }, 10_000);
    timer.unref?.();
    this.pendingInteractions.set(requestId, { resolve: prompt.resolve, timer });
    this.enqueueEvent({
      type: "interaction",
      requestId,
      kind: "prompt",
      message: String(prompt.txt ?? ""),
      options,
    });
  }

  private respondInteraction(requestId: string, response: unknown): boolean {
    const pending = this.pendingInteractions.get(requestId);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.pendingInteractions.delete(requestId);
    pending.resolve(typeof response === "string" || typeof response === "boolean" ? response : false);
    return true;
  }

  /** Boot the engine and announce readiness with a full snapshot. */
  async start(): Promise<void> {
    if (this.server) throw new Error("EngineHost is already started.");
    // Checkpoints are managed here (through the FIFO), not inside the server.
    const server = createHeadlessServer();
    await server.start({ checkpointMs: 0, logPumpMs: this.logPumpMs });
    this.server = server;
    this.runner = createCommandRunner({
      server,
      enqueueEvent: (event) => this.enqueueEvent(event),
      onCommandStart: (command) => {
        const origin = typeof command.origin === "string" ? command.origin : undefined;
        this.currentOrigin = origin;
        setDialogOrigin(origin);
      },
      onCommandEnd: () => {
        this.currentOrigin = undefined;
        setDialogOrigin(undefined);
      },
      respondInteraction: (requestId, response) => this.respondInteraction(requestId, response),
    });

    if (!server.wasLoadedFromSave()) {
      // New game: the original interactive tutorial restricts the terminal;
      // a headless server has nobody to click through it (phase-0 parity).
      server.endTutorial();
      console.log("[engine-host] new game: interactive tutorial ended");
    }

    this.version = 1;
    this.lastSnapshot = captureViewSnapshot(1);
    this.send({
      kind: "ready",
      session: this.session,
      version: this.version,
      snapshot: this.lastSnapshot,
      state: this.getStatusState(),
    });

    if (this.syncIntervalMs > 0) {
      this.syncTimer = setInterval(() => this.tick(), this.syncIntervalMs);
    }
    if (this.checkpointMs > 0) {
      this.checkpointTimer = setInterval(() => this.enqueueCheckpoint(), this.checkpointMs);
    }
  }

  /** Route one IPC message ({ kind: "request", id, method, params }). */
  handleMessage(raw: unknown): void {
    const message = raw as IpcRequest;
    if (!message || typeof message !== "object" || message.kind !== "request") return;
    const id = message.id;
    try {
      switch (message.method) {
        case "ping":
          this.reply(id, true, { pong: true });
          break;
        case "getSnapshot":
          this.reply(id, true, {
            session: this.session,
            version: this.version,
            snapshot: this.snapshotNow(),
            state: this.getStatusState(),
          });
          break;
        case "getStatus":
          this.reply(id, true, this.getStatusResult());
          break;
        case "exportSave":
          void this.exportSavePayload().then(
            (result) => this.reply(id, true, result),
            (error: unknown) => this.reply(id, false, errorMessage(error)),
          );
          break;
        case "query": {
          const params = isRecord(message.params) ? message.params : {};
          const name = typeof params.name === "string" ? params.name : "";
          try {
            const result = runPublicQuery(name, params.params);
            this.reply(id, true, { name, result, version: this.version, session: this.session });
          } catch (error) {
            this.reply(id, false, errorMessage(error));
          }
          break;
        }
        case "listSnapshots":
          void listSnapshots().then(
            (snapshots) => this.reply(id, true, { snapshots }),
            (error: unknown) => this.reply(id, false, errorMessage(error)),
          );
          break;
        case "command":
          void this.handleCommand(id, (message.params ?? {}) as CommandParams);
          break;
        default:
          this.reply(id, false, `Unknown method: ${String(message.method)}`);
      }
    } catch (error) {
      this.reply(id, false, errorMessage(error));
    }
  }

  /** True once an import/restore/reset switch succeeded and the process is
   * about to exit. Signal handlers must not perform a final save then. */
  isRestartPending(): boolean {
    return this.restartScheduled || isSaveRestartPending();
  }

  /** Graceful shutdown: final save, stop the loop, clear timers. */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.clearTimers();
    for (const pending of this.pendingInteractions.values()) clearTimeout(pending.timer);
    this.pendingInteractions.clear();
    // During a restart barrier Server.stop skips the final save; the newly
    // switched save (or intentional reset) must stay untouched.
    if (this.server) await this.server.stop();
    this.unsubscribeEvents?.();
    this.unsubscribeEvents = null;
  }

  // -------------------------------------------------------------------------
  // Sync loop
  // -------------------------------------------------------------------------

  /** Capture, diff and broadcast one sync message. Synchronous; safe to call
   * directly after a command for an immediate post-command flush. */
  tick(): void {
    if (this.stopped || !this.server) return;
    let next: ViewSnapshot;
    try {
      next = captureViewSnapshot(this.version);
    } catch (error) {
      console.error("[engine-host] snapshot capture failed:", error);
      return;
    }
    let patches: Patch[];
    try {
      patches = diffSnapshot(this.lastSnapshot, next);
    } catch (error) {
      console.error("[engine-host] snapshot diff failed:", error);
      return;
    }
    const events = this.eventQueue.splice(0);
    if (patches.length === 0 && events.length === 0) return;
    this.version += 1;
    next.version = this.version;
    this.lastSnapshot = next;
    this.send({
      kind: "sync",
      session: this.session,
      version: this.version,
      patches,
      events,
      snapshot: null,
    });
  }

  private snapshotNow(): ViewSnapshot {
    // NOTE: deliberately does NOT advance this.lastSnapshot — the diff
    // baseline must stay the last *broadcast* snapshot (ready/sync), otherwise
    // clients that never saw this capture would miss patches.
    return captureViewSnapshot(this.version);
  }

  private enqueueEvent(event: ProtocolEvent): void {
    this.eventQueue.push(event);
  }

  private onServerEvent(event: ServerEvent): void {
    switch (event.type) {
      case "offlineProgress":
        console.log(
          `[engine-host] offline progress settled: offlineForMs=${Math.round(event.timeOfflineMs)} ` +
            `hackingIncome=${event.hackingIncome.toFixed(0)} hacknet=${event.hacknetProduction.toFixed(0)} ` +
            `reputation=${event.reputation.toFixed(2)}`,
        );
        this.enqueueEvent(event);
        break;
      case "scriptLog":
      case "toast":
      case "alert":
      case "dialog":
      case "scriptFinished":
        this.enqueueEvent(event);
        break;
      case "navigate":
        this.enqueueEvent({ ...event, origin: this.currentOrigin });
        break;
      case "buiOpen":
        this.enqueueEvent({ ...event, origin: this.currentOrigin });
        break;
      case "terminalOutput":
      case "autosaveDisabled":
        // Terminal history travels inside the ViewSnapshot; autosave warnings
        // already arrive as toasts. Console printing stays in Server.ts.
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Commands
  // -------------------------------------------------------------------------

  private async handleCommand(id: string | number | undefined, params: CommandParams): Promise<void> {
    if (!this.runner || !this.server) {
      this.reply(id, false, "Engine is not started.");
      return;
    }
    const cmdId = typeof params.cmdId === "string" ? params.cmdId : `cmd-${id ?? "unknown"}`;
    const command: CommandRequest = {
      cmdId,
      type: String(params.type ?? ""),
      payload: params.payload ?? {},
      baseVersion: params.baseVersion,
      origin: typeof params.origin === "string" ? params.origin : undefined,
    };
    if (command.type.length === 0) {
      this.reply(id, false, { cmdId, ok: false, error: "Missing params.type", version: this.version, session: this.session });
      return;
    }
    if (this.isRestartPending()) {
      this.reply(id, true, {
        cmdId,
        ok: false,
        error: "Engine is restarting after a save switch; command rejected",
        version: this.version,
        session: this.session,
      });
      return;
    }
    const reply = await this.runner(command);
    // Flush the sync stream synchronously first so the response version and
    // the following sync message agree on the post-command state.
    if (!this.restartScheduled) this.tick();
    const result: Record<string, unknown> = {
      cmdId: reply.cmdId,
      ok: reply.ok,
      version: this.version,
      session: this.session,
    };
    if (reply.ok) result.result = reply.result;
    else result.error = reply.error;
    if (params.includeSnapshot && reply.ok && !reply.restart) {
      result.snapshot = this.snapshotNow();
    }
    this.reply(id, true, result);
    if (reply.restart) this.scheduleRestartExit();
  }

  private enqueueCheckpoint(): void {
    if (!this.runner || this.stopped || this.isRestartPending()) return;
    this.checkpointCounter++;
    void this.runner({
      cmdId: `checkpoint-${this.checkpointCounter}`,
      type: "game.saveNow",
      payload: { emitToast: false },
    }).then(
      () => {
        this.checkpointErrors = 0;
      },
      (error: unknown) => {
        this.checkpointErrors++;
        if (this.checkpointErrors <= 3) {
          console.error("[engine-host] checkpoint save failed:", errorMessage(error));
        }
      },
    );
  }

  private scheduleRestartExit(): void {
    if (this.restartScheduled) return;
    this.restartScheduled = true;
    // Leave a short window for the IPC reply to flush, then exit without
    // saving (the freshly written save file must stay untouched).
    setTimeout(() => {
      console.log("[engine-host] restart requested; exiting for gateway respawn");
      try {
        this.server?.dispose();
      } catch (error) {
        console.error("[engine-host] dispose during restart failed:", error);
      }
      this.clearTimers();
      this.stopped = true;
      process.exit(0);
    }, RESTART_EXIT_DELAY_MS);
  }

  // -------------------------------------------------------------------------
  // Read-only methods
  // -------------------------------------------------------------------------

  private async exportSavePayload(): Promise<{
    binary: boolean;
    saveBase64: string;
    fileName: string;
    playerIdentifier: string;
  }> {
    if (!this.server) throw new Error("Engine is not started.");
    const { save, fileName } = await this.server.exportSave();
    const binary = save instanceof Uint8Array;
    // Buffer is available in the Node bundle (webpack target: node).
    const saveBase64 = binary ? Buffer.from(save).toString("base64") : String(save);
    return { binary, saveBase64, fileName, playerIdentifier: Player.identifier };
  }

  private getStatusState(): ReturnType<HeadlessServer["getState"]> | null {
    return this.server ? this.server.getState() : null;
  }

  private getStatusResult(): Record<string, unknown> {
    const state = this.getStatusState();
    return {
      session: this.session,
      version: this.version,
      gameVersion: CONSTANTS.VersionString,
      engineRunning: Engine.isRunning,
      player: state?.player ?? null,
      servers: state?.servers ?? [],
      scripts: state?.scripts ?? [],
      save: {
        loadedFromSave: this.server?.wasLoadedFromSave() ?? false,
        lastSave: Player.lastSave,
        fileName: getSaveFileName(),
        dataDir: process.env.BITBURNER_DATA_DIR ?? null,
      },
    };
  }

  // -------------------------------------------------------------------------
  // Plumbing
  // -------------------------------------------------------------------------

  private reply(id: string | number | undefined, ok: boolean, payload: unknown): void {
    const message = ok ? { kind: "response", id, ok, result: payload } : { kind: "response", id, ok, error: payload };
    try {
      this.send(message);
    } catch (error) {
      console.error("[engine-host] failed to send IPC message:", error);
    }
  }

  private clearTimers(): void {
    if (this.syncTimer !== null) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.checkpointTimer !== null) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = null;
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createEngineHost(options: EngineHostOptions): EngineHost {
  return new EngineHost(options);
}
