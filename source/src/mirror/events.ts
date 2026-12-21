/**
 * Event bridge: server sync events (PROTOCOL.md section 5) → original UI
 * emitters. Each connected client renders the broadcast side effects on its own.
 */

import type { FileChangeAction, SyncEvent } from "./types";

import { SnackbarEvents } from "../ui/React/Snackbar";
import { AlertEvents } from "../ui/React/AlertManager";
import { dialogBoxCreate } from "../ui/React/DialogBox";
import { EditorEvents } from "../ScriptEditor/EditorData";
import { Settings } from "../Settings/Settings";
import { ToastVariant } from "@enums";
import { convertTimeMsToTimeElapsedString } from "../utils/StringHelperFunctions";
import { formatMoney, formatReputation } from "../ui/formatNumber";
import { Page, Router } from "../ui/Router";
import { Factions } from "../Faction/Factions";
import { PromptEvent } from "../ui/React/PromptManager";
import { BuiOpenEvents } from "../ui/BrowserUi/BuiEvents";
import { tryCommand } from "./actions";

import type { ContentFilePath } from "../Paths/ContentFile";

export function handleSyncEvent(event: SyncEvent): void {
  if (!event || typeof event.type !== "string") return;
  switch (event.type) {
    case "toast": {
      const variant = toToastVariant(event.variant);
      SnackbarEvents.emit(event.message ?? "", variant, event.duration ?? 2000);
      return;
    }
    case "alert":
      AlertEvents.emit(event.message ?? "");
      return;
    case "dialog":
      dialogBoxCreate(event.message ?? "");
      return;
    case "offlineProgress": {
      // Matches the intent of the original offline-progress modal; skipped when
      // the player suppressed load popups (same setting as the original).
      if (Settings.SuppressLoadPopups) return;
      AlertEvents.emit(
        [
          `离线时长：${convertTimeMsToTimeElapsedString(event.timeOfflineMs ?? 0)}`,
          "",
          `入侵收入：${formatMoney(event.hackingIncome ?? 0)}`,
          `Hacknet 收入：${formatMoney(event.hacknetProduction ?? 0)}`,
          `派系声望：${formatReputation(event.reputation ?? 0)}`,
        ].join("\n"),
      );
      return;
    }
    case "fileChanged": {
      if (typeof event.hostname === "string" && typeof event.filename === "string") {
        // EditorEvents is typed as (hostname, filePath) in EditorData; the event
        // bus carries an optional third action argument at runtime so the editor
        // can distinguish write from hard delete.
        const action: FileChangeAction | undefined =
          event.action === "delete" || event.action === "write" ? event.action : undefined;
        (EditorEvents.emit as (host: string, path: ContentFilePath, action?: FileChangeAction) => void)(
          event.hostname,
          event.filename as ContentFilePath,
          action,
        );
      }
      return;
    }
    case "navigate": {
      handleNavigate(event.page, event.context);
      return;
    }
    case "buiOpen": {
      if (typeof event.hostname === "string" && event.hostname && typeof event.filename === "string" && event.filename) {
        const args = Array.isArray(event.args)
          ? event.args.filter(
              (arg): arg is string | number | boolean =>
                typeof arg === "string" || typeof arg === "number" || typeof arg === "boolean",
            )
          : [];
        BuiOpenEvents.emit({ hostname: event.hostname, filename: event.filename, args });
      }
      return;
    }
    case "interaction": {
      if (event.kind === "prompt" && typeof event.requestId === "string") {
        const requestId = event.requestId;
        const options = (event.options ?? {}) as { type?: string; choices?: string[] };
        PromptEvent.emit({
          txt: String(event.message ?? ""),
          options,
          resolve: (value: boolean | string) => {
            tryCommand("script.respond", { requestId, response: value });
          },
        });
      }
      return;
    }
    // scriptLog: log lines already live in the mirrored RunningScript.logs.
    // scriptFinished: reflected by the activeScripts snapshot.
    default:
      return;
  }
}

function toToastVariant(variant: unknown): ToastVariant {
  if (typeof variant === "string" && Object.values(ToastVariant).includes(variant as ToastVariant)) {
    return variant as ToastVariant;
  }
  return ToastVariant.INFO;
}

/** Replay a server-side Router.toPage through the original client Router. */
function handleNavigate(pageValue: unknown, rawContext: unknown): void {
  if (typeof pageValue !== "string" || pageValue.length === 0) return;
  if (!Object.values(Page).includes(pageValue as Page)) return;
  const page = pageValue as Page;
  const ctx = (rawContext && typeof rawContext === "object" ? rawContext : {}) as Record<string, unknown>;
  try {
    switch (page) {
      case Page.ScriptEditor: {
        const entries = Array.isArray(ctx.files) ? (ctx.files as [string, string][]) : [];
        const files = new Map(entries.filter((entry) => Array.isArray(entry) && typeof entry[0] === "string"));
        const rawOptions = (ctx.options ?? {}) as { vim?: unknown; hostname?: unknown };
        const options = {
          vim: rawOptions.vim === true,
          hostname: typeof rawOptions.hostname === "string" ? rawOptions.hostname : "home",
        };
        Router.toPage(Page.ScriptEditor, { files, options } as never);
        return;
      }
      case Page.Faction:
      case Page.FactionAugmentations: {
        const name = typeof ctx.factionName === "string" ? ctx.factionName : "";
        if (!Object.hasOwn(Factions, name)) return;
        const faction = Factions[name as keyof typeof Factions];
        Router.toPage(page, { faction } as never);
        return;
      }
      case Page.ActiveScripts: {
        const serverName = typeof ctx.serverName === "string" ? ctx.serverName : undefined;
        Router.toPage(page, (serverName ? { serverName } : {}) as never);
        return;
      }
      case Page.Options: {
        const tab = typeof ctx.tab === "string" ? ctx.tab : undefined;
        Router.toPage(page, (tab ? { tab } : {}) as never);
        return;
      }
      case Page.Documentation: {
        const docPage = typeof ctx.docPage === "string" ? ctx.docPage : undefined;
        Router.toPage(page, (docPage ? { docPage } : {}) as never);
        return;
      }
      case Page.BitVerse:
        Router.toPage(page, { flume: ctx.flume === true, quick: ctx.quick === true } as never);
        return;
      case Page.Location:
      case Page.CustomPage:
      case Page.ImportSave:
        // These contexts carry in-memory objects/save buffers that are not part
        // of the navigation event; no navigation is safer than a broken page.
        return;
      default:
        Router.toPage(page as never);
    }
  } catch (error) {
    console.error(`mirror: failed to navigate to ${page}:`, error);
  }
}
