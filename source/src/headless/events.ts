import { EventEmitter } from "../utils/EventEmitter";
import type { BuiOpenPayload } from "../ui/BrowserUi/protocol";

/**
 * Structured events produced by the engine after the headless/server
 * decoupling (see docs/PROTOCOL.md). All payloads are plain data so they can be
 * serialized to log files, IPC gateways or clients. Client-only code may
 * import this module: it is a plain event bus with no Node or DOM dependency.
 *
 * Before the phase-1 UI event bus exists, the headless runner prints these
 * events to the console.
 */
export type ServerEvent =
  | {
      /** Emitted by Engine.load after offline progress has been settled. */
      type: "offlineProgress";
      timeOfflineMs: number;
      hackingIncome: number;
      /** Money (or hashes, if hacknet servers exist) produced by hacknet. */
      hacknetProduction: number;
      reputation: number;
    }
  | {
      /** Autosave is disabled in settings; the engine will retry periodically. */
      type: "autosaveDisabled";
    }
  | {
      /** A toast (from SnackbarEvents). Non-string payloads are stringified. */
      type: "toast";
      message: string;
      variant: string;
      duration: number | null;
    }
  | {
      /** A modal alert (from AlertEvents). Only string payloads are forwarded. */
      type: "alert";
      message: string;
      /** Originating browser page id; missing means no page should display it. */
      origin?: string;
    }
  | {
      /** A dialog box (dialogBoxCreate): React nodes are converted to text. */
      type: "dialog";
      message: string;
      /** Originating browser page id; missing means no page should display it. */
      origin?: string;
    }
  | {
      /** A line written by a running script to its log (ns.print, ns.tprint, errors). */
      type: "scriptLog";
      pid: number;
      filename: string;
      server: string;
      message: string;
    }
  | {
      /** A line appended to the terminal output history. */
      type: "terminalOutput";
      text: string;
      color: string;
    }
  | {
      /** A worker script exited (emitted by the headless log-drain hook). */
      type: "scriptFinished";
      pid: number;
    }
  | {
      /** A server-side command requested UI navigation (e.g. nano -> editor). */
      type: "navigate";
      page: string;
      context?: Record<string, unknown>;
    }
  | ({
      /** Open a .bui browser UI window on the originating browser page. */
      type: "buiOpen";
    } & BuiOpenPayload);

export const ServerEvents = new EventEmitter<[ServerEvent]>();
