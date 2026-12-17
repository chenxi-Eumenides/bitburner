/**
 * Mirror WebSocket client (PROTOCOL.md section 6.1).
 *
 * - Connects to the same-origin `/ws` endpoint and applies `snapshot`/`patch`
 *   messages to a local pure-JSON ViewSnapshot, hydrating the original game
 *   globals on every update.
 * - Exposes `sendCommand` (WS command + ack promise) and `rpcCommand`
 *   (synchronous XHR POST /api/command with sync:true for write entries that
 *   must observe their own result before returning).
 * - Reconnects automatically with exponential backoff (300ms → 2s) while
 *   keeping the last mirror alive.
 */

import type {
  ClientMessage,
  Command,
  CommandResult,
  PatchOp,
  ServerMessage,
  SyncEvent,
  UnknownSyncEvent,
  ViewSnapshot,
} from "./types";
import { hydrateFromSnapshot } from "./hydrate";
import { handleSyncEvent } from "./events";
import { GameCycleEvents } from "../GameCycleEvents";

export type MirrorStatus = "connecting" | "connected" | "reconnecting" | "error";

const MIN_BACKOFF_MS = 300;
const MAX_BACKOFF_MS = 2000;
const ACK_TIMEOUT_MS = 15000;

let ws: WebSocket | null = null;
let session: string | null = null;
let version = 0;
let snapshot: ViewSnapshot | null = null;
let status: MirrorStatus = "connecting";
let reconnectAttempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let closedByPage = false;
let everConnected = false;

let firstSnapshotResolve: (() => void) | null = null;
let firstSnapshotPromise: Promise<void> | null = null;

let cmdIdCounter = 0;
const pendingAcks = new Map<string, { resolve: (result: CommandResult) => void; timer: ReturnType<typeof setTimeout> }>();
const eventListeners = new Set<(event: SyncEvent) => void>();
const connectionSubscribers = new Set<(s: MirrorStatus) => void>();

//#region lifecycle

/** Start the mirror connection and resolve once the first snapshot is applied. */
export function ensureMirrorConnection(): Promise<void> {
  if (firstSnapshotPromise === null) {
    firstSnapshotPromise = new Promise<void>((resolve) => {
      firstSnapshotResolve = resolve;
    });
    connectOnce();
    registerPageUnloadHook();
  }
  return firstSnapshotPromise;
}

function connectOnce(): void {
  if (closedByPage) return;
  setStatus("connecting");
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  let socket: WebSocket;
  try {
    socket = new WebSocket(`${protocol}://${location.host}/ws`);
  } catch (error) {
    console.error("mirror: failed to open WebSocket:", error);
    scheduleReconnect();
    return;
  }
  ws = socket;

  socket.onopen = () => {
    reconnectAttempt = 0;
  };
  socket.onmessage = (event: MessageEvent) => {
    let message: ServerMessage;
    try {
      message = JSON.parse(typeof event.data === "string" ? event.data : String(event.data)) as ServerMessage;
    } catch (error) {
      console.error("mirror: invalid WS message:", error);
      return;
    }
    try {
      handleMessage(message);
    } catch (error) {
      console.error("mirror: error handling WS message:", error);
    }
  };
  socket.onerror = () => {
    // onclose follows; reconnection handled there.
  };
  socket.onclose = () => {
    if (ws === socket) ws = null;
    for (const [cmdId, entry] of pendingAcks) {
      clearTimeout(entry.timer);
      pendingAcks.delete(cmdId);
      entry.resolve({ ok: false, error: "Mirror connection closed before the command was acknowledged" });
    }
    if (closedByPage) return;
    scheduleReconnect();
  };
}

function scheduleReconnect(): void {
  if (closedByPage || reconnectTimer !== null) return;
  const delay = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * Math.pow(2, reconnectAttempt));
  reconnectAttempt++;
  setStatus(everConnected ? "reconnecting" : "connecting");
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectOnce();
  }, delay);
}

function registerPageUnloadHook(): void {
  const close = () => {
    closedByPage = true;
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      ws?.close();
    } catch {
      // Ignore close errors during unload.
    }
    ws = null;
  };
  window.addEventListener("beforeunload", close);
  window.addEventListener("pagehide", (event: PageTransitionEvent) => {
    if (!event.persisted) close();
  });
}

//#endregion lifecycle

//#region server messages

function handleMessage(message: ServerMessage): void {
  switch (message.type) {
    case "snapshot": {
      applySnapshot(message.snapshot, message.session, message.version);
      everConnected = true;
      setStatus("connected");
      firstSnapshotResolve?.();
      firstSnapshotResolve = null;
      return;
    }
    case "patch": {
      handlePatchMessage(message);
      return;
    }
    case "ack": {
      handleAckMessage(message);
      return;
    }
    case "pong":
      return;
    default:
      return;
  }
}

function handlePatchMessage(message: Extract<ServerMessage, { type: "patch" }>): void {
  const events = message.events ?? [];

  // Engine restarted / full reload: the server either re-sends a snapshot or we
  // must request one for the new session.
  if (message.session !== session) {
    if (message.snapshot) {
      applySnapshot(message.snapshot, message.session, message.version);
    } else {
      version = message.version;
      resync();
    }
    handleEvents(events);
    return;
  }

  if (message.snapshot) {
    // Whole-state replacement after import/prestige etc.
    applySnapshot(message.snapshot, message.session, message.version);
    handleEvents(events);
    return;
  }

  const patches = Array.isArray(message.patches) ? message.patches : [];
  if (message.version <= version && patches.length > 0) {
    // Already-applied (or stale) update; only surface events.
    handleEvents(events);
    return;
  }
  if (message.version > version + 1) {
    // Version gap: pull a full snapshot instead of guessing.
    version = message.version;
    handleEvents(events);
    resync();
    return;
  }

  applyPatchesToSnapshot(patches);
  version = message.version;
  // Hydrate the mirror before dispatching events so event handlers (e.g. an
  // editor reacting to fileChanged) observe the new state.
  if (patches.length > 0) afterMirrorUpdate();
  // Event-only messages (e.g. a navigate targeted at this client) do not
  // change state; skip a full re-hydration in that case.
  handleEvents(events);
}

function handleAckMessage(message: Extract<ServerMessage, { type: "ack" }>): void {
  if (typeof message.version === "number") version = message.version;
  if (message.session && message.session !== session && message.snapshot) {
    // Session changed while we still held an old one (e.g. import): reset.
    applySnapshot(message.snapshot, message.session, message.version);
  } else if (message.snapshot) {
    applySnapshot(message.snapshot, session ?? message.session, message.version);
  }
  const pending = pendingAcks.get(message.cmdId);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingAcks.delete(message.cmdId);
  pending.resolve({
    ok: message.ok,
    result: message.result,
    error: message.error,
    version: message.version,
    session: message.session,
    snapshot: message.snapshot,
  });
}

//#endregion server messages

//#region snapshot / patch application

/**
 * Store and hydrate a full snapshot. A different session id resets the mirror
 * (each load* call replaces its module state, and Terminal/pool state is
 * explicitly rebuilt inside hydrateFromSnapshot).
 */
export function applySnapshot(next: ViewSnapshot, nextSession?: string, envelopeVersion?: number): void {
  if (!next || typeof next !== "object") {
    console.error("mirror: received invalid snapshot");
    return;
  }
  if (nextSession && nextSession !== session) {
    // New engine session: discard command history of the old one.
    for (const [cmdId, entry] of pendingAcks) {
      clearTimeout(entry.timer);
      pendingAcks.delete(cmdId);
      entry.resolve({ ok: false, error: "Engine session changed before the command was acknowledged" });
    }
  }
  session = nextSession ?? session;
  // Trust the transport envelope version when present: the snapshot's own
  // `version` field may be from generation time; envelope is authoritative.
  version = typeof envelopeVersion === "number" ? envelopeVersion : next.version;
  snapshot = next;
  hydrateFromSnapshot(next);
  // Also notify UI when a full snapshot replaces the mirror (engine restart,
  // import/restore, resync, or an RPC response carrying a snapshot).
  GameCycleEvents.emit();
}

function applyPatchesToSnapshot(patches: PatchOp[]): void {
  if (!snapshot) return;
  for (const op of patches) {
    if (!op || !Array.isArray(op.path) || op.path.length === 0) continue;
    const parent = resolveParent(snapshot, op.path);
    if (parent === null || typeof parent !== "object") {
      console.warn(`mirror: cannot apply patch at path /${op.path.join("/")}`);
      continue;
    }
    const key = op.path[op.path.length - 1];
    if (op.op === "set") {
      (parent as Record<string | number, unknown>)[key as string | number] = op.value;
    } else if (op.op === "delete") {
      delete (parent as Record<string | number, unknown>)[key as string | number];
    }
  }
}

function resolveParent(root: unknown, path: string[]): unknown {
  let current: unknown = root;
  for (let index = 0; index < path.length - 1; index++) {
    if (current === null || typeof current !== "object") return null;
    const key = path[index];
    const container = current as Record<string | number, unknown>;
    if (!(key in container)) container[key as string | number] = {};
    current = container[key as string | number];
  }
  return current;
}

/** Re-hydrate the original globals from the updated snapshot and refresh UI. */
function afterMirrorUpdate(): void {
  if (!snapshot) return;
  hydrateFromSnapshot(snapshot);
  GameCycleEvents.emit();
}

function handleEvents(events: (SyncEvent | UnknownSyncEvent)[]): void {
  for (const event of events ?? []) {
    for (const listener of eventListeners) {
      try {
        listener(event as SyncEvent);
      } catch (error) {
        console.error("mirror: event listener failed:", error);
      }
    }
    try {
      handleSyncEvent(event as SyncEvent);
    } catch (error) {
      console.error("mirror: failed to dispatch sync event:", error);
    }
  }
}

//#endregion snapshot / patch application

//#region commands

function nextCmdId(): string {
  cmdIdCounter += 1;
  return `c-${Date.now().toString(36)}-${cmdIdCounter}`;
}

/**
 * Send a write command to the server. WS path by default; pass `{ sync: true }`
 * to use the synchronous XHR RPC instead (see rpcCommand).
 */
export function sendCommand(type: string, payload?: unknown, options?: { sync?: boolean }): Promise<CommandResult> {
  if (options?.sync) {
    return Promise.resolve(rpcCommand(type, payload));
  }
  const cmdId = nextCmdId();
  const cmd: Command = { cmdId, type, payload: payload ?? {}, baseVersion: version };
  return new Promise<CommandResult>((resolve) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      resolve({ ok: false, error: "Mirror connection is offline" });
      return;
    }
    const timer = setTimeout(() => {
      pendingAcks.delete(cmdId);
      resolve({ ok: false, error: `Command ${type} timed out` });
    }, ACK_TIMEOUT_MS);
    pendingAcks.set(cmdId, { resolve, timer });
    const message: ClientMessage = { type: "command", cmd };
    try {
      ws.send(JSON.stringify(message));
    } catch (error) {
      clearTimeout(timer);
      pendingAcks.delete(cmdId);
      resolve({ ok: false, error: `Failed to send command: ${String(error)}` });
    }
  });
}

/**
 * Synchronous command RPC via POST /api/command with sync:true. The response
 * carries the post-command snapshot which is applied immediately, so code can
 * read back the new state right after this returns. Network failures return
 * `{ ok: false }` instead of throwing.
 */
export function rpcCommand(type: string, payload?: unknown): CommandResult {
  const cmdId = nextCmdId();
  const body = JSON.stringify({ cmdId, type, payload: payload ?? {}, baseVersion: version, sync: true });
  try {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/command", false);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.send(body);
    if (xhr.status < 200 || xhr.status >= 300) {
      return { ok: false, error: `HTTP ${xhr.status}: ${xhr.responseText.slice(0, 200)}` };
    }
    const response = JSON.parse(xhr.responseText) as CommandResult & { cmdId?: string };
    if (typeof response.version === "number") version = response.version;
    if (response.snapshot) {
      applySnapshot(response.snapshot, response.session ?? session ?? undefined, response.version);
    } else if (response.session && response.session !== session) {
      // Session changed without a snapshot: pull a fresh one over HTTP.
      resync();
    }
    return {
      ok: !!response.ok,
      result: response.result,
      error: response.error,
      version: response.version,
      session: response.session,
    };
  } catch (error) {
    return { ok: false, error: `Command ${type} failed: ${String(error)}` };
  }
}

//#endregion commands

//#region status / resync / events

export interface MirrorStatusInfo {
  status: MirrorStatus;
  session: string | null;
  version: number;
  connected: boolean;
  hasSnapshot: boolean;
}

export function getMirrorStatus(): MirrorStatusInfo {
  return {
    status,
    session,
    version,
    connected: !!ws && ws.readyState === WebSocket.OPEN,
    hasSnapshot: snapshot !== null,
  };
}

export function subscribeConnection(listener: (s: MirrorStatus) => void): () => void {
  connectionSubscribers.add(listener);
  listener(status);
  return () => connectionSubscribers.delete(listener);
}

export function onEvent(listener: (event: SyncEvent) => void): () => void {
  eventListeners.add(listener);
  return () => eventListeners.delete(listener);
}

/** Request a full snapshot (WS when open, HTTP /api/state as fallback). */
export function resync(): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    const message: ClientMessage = { type: "resync" };
    ws.send(JSON.stringify(message));
    return;
  }
  fetch("/api/state")
    .then((response) => response.json())
    .then((data: { ok?: boolean; session?: string; version?: number; snapshot?: ViewSnapshot }) => {
      if (data?.ok && data.snapshot) {
        applySnapshot(data.snapshot, data.session, data.version);
        setStatus("connected");
      }
    })
    .catch((error) => console.error("mirror: resync over HTTP failed:", error));
}

function setStatus(next: MirrorStatus): void {
  if (status === next) return;
  status = next;
  for (const listener of connectionSubscribers) {
    try {
      listener(status);
    } catch (error) {
      console.error("mirror: status listener failed:", error);
    }
  }
}

//#endregion status / resync / events

// Hook used by Settings.ts to avoid a circular static import (Settings <->
// mirror/client). Client bundle only; harmless in tests importing this module.
(typeof globalThis !== "undefined"
  ? (globalThis as { __bitburnerSendCommand?: (type: string, payload: Record<string, unknown>) => Promise<unknown> })
  : {}
).__bitburnerSendCommand = (type, payload) => sendCommand(type, payload);

// Leaf RPC hook used by mirror/actions.ts (and Settings-style helpers) so game
// helper modules can call server commands without importing this module.
(typeof globalThis !== "undefined"
  ? (globalThis as { __bitburnerRpcCommand?: (type: string, payload?: unknown) => CommandResult })
  : {}
).__bitburnerRpcCommand = (type, payload) => rpcCommand(type, payload);
