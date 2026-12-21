/**
 * Wire types for the mirror client. See PROTOCOL.md sections 2/5/6/7.
 *
 * The real-time sync protocol is independent from the official save format:
 * `ViewSnapshot.modules` holds already-parsed JSON data (not strings), which the
 * client JSON.stringify's again before handing it to the original load* functions.
 */

/** ViewSnapshot (PROTOCOL.md section 2). */
export interface ViewSnapshot {
  protocol: number;
  gameVersion: string;
  version: number;
  serverTime: number;
  modules: {
    player: unknown;
    servers: unknown;
    companies: unknown;
    factions: unknown;
    aliases: Record<string, string>;
    globalAliases: Record<string, string>;
    stockMarket: unknown;
    settings: unknown;
    gangs: unknown;
    staneksGift: unknown;
    go: unknown;
    darknet: unknown;
    infiltrations: unknown;
  };
  terminal: {
    currDir: string;
    commandHistory: string[];
    output: TerminalOutputDTO[];
    busy: boolean;
  };
  tutorial: { isRunning: boolean; currStep: number };
  activeScripts: ActiveScriptDTO[];
  runtime: {
    serverRam: Record<string, number>;
  };
  meta: {
    money: number;
    hacking: number;
    bitNodeN: number;
    totalPlaytime: number;
    runningScripts: number;
    activeScriptCount: number;
  };
}

/** Structured DTOs for Terminal.outputHistory entries (Output | Link | RawOutput). */
export type TerminalOutputDTO =
  | { kind: "output"; text: string; color: "primary" | "error" | "success" | "info" | "warn" }
  | { kind: "link"; path: string[] | string; text: string; dashes: string }
  | { kind: "raw"; html?: string; text?: string };

/** One entry of ViewSnapshot.activeScripts. */
export interface ActiveScriptDTO {
  pid: number;
  hostname: string;
  /** RunningScript serialized via Replacer (ctor wrapper format, revivable). */
  serialized: unknown;
  pidField?: number;
  parent?: number;
  temporary?: boolean;
  logs?: string[];
  ramUsedByServer?: number;
}

/** JSON Patch subset: { op: "set" | "delete", path: string[], value?: unknown } */
export interface PatchOp {
  op: "set" | "delete";
  path: string[];
  value?: unknown;
}

/** File event kind: write = created/updated, delete = removed on the server. */
export type FileChangeAction = "write" | "delete";

/** One-shot UI side effects broadcast to every client (PROTOCOL.md section 5). */
export type SyncEvent =
  | { type: "toast"; message: string; variant?: string; duration?: number | null }
  | { type: "buiOpen"; hostname: string; filename: string; args?: (string | number | boolean)[] }
  | { type: "alert"; message: string }
  | { type: "dialog"; message: string }
  | {
      type: "offlineProgress";
      timeOfflineMs?: number;
      hackingIncome?: number;
      hacknetProduction?: number;
      reputation?: number;
    }
  | { type: "fileChanged"; action?: FileChangeAction; hostname: string; filename: string }
  | { type: "scriptLog"; pid: number; filename?: string; server?: string; message?: string }
  | { type: "scriptFinished"; pid: number }
  | { type: "navigate"; page?: string; context?: unknown }
  | {
      type: "interaction";
      requestId?: string;
      kind?: string;
      message?: string;
      options?: { type?: string; choices?: string[] };
      choices?: unknown;
    };

/** Events with types the client does not know yet (forward compatibility). */
export type UnknownSyncEvent = { type: string; [key: string]: unknown };

/** A write command for the server-side FIFO queue (PROTOCOL.md section 4). */
export interface Command {
  cmdId: string;
  type: string;
  payload?: unknown;
  baseVersion?: number;
}

export interface CommandResult {
  ok: boolean;
  result?: unknown;
  error?: string;
  version?: number;
  session?: string;
  snapshot?: ViewSnapshot | null;
}

/** Gateway → client WS messages (PROTOCOL.md section 6.1). */
export type ServerMessage =
  | { type: "snapshot"; session: string; version: number; snapshot: ViewSnapshot }
  | {
      type: "patch";
      session: string;
      version: number;
      patches: PatchOp[];
      events?: SyncEvent[];
      snapshot?: ViewSnapshot | null;
    }
  | {
      type: "ack";
      cmdId: string;
      ok: boolean;
      result?: unknown;
      error?: string;
      version?: number;
      session?: string;
      snapshot?: ViewSnapshot | null;
    }
  | { type: "pong" };

/** Client → gateway WS messages (PROTOCOL.md section 6.1). */
export type ClientMessage =
  | { type: "command"; cmd: Command }
  | { type: "resync" }
  | { type: "ping" };
