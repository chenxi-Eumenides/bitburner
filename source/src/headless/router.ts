/**
 * Server-side Router implementation for the headless engine.
 *
 * Original terminal commands (nano/vim/download, installation flows, etc.)
 * call `Router.toPage(...)`. There is no browser route stack inside the
 * engine, so the router serializes the destination and broadcasts a
 * `navigate` sync event; each connected client replays it through its own
 * original `Router.toPage` (PROTOCOL.md section 5).
 */
import { Page, setRouter, type Page as PageType, type IRouter } from "../ui/Router";
import { ServerEvents } from "./events";

let currentPage: PageType = Page.Terminal;
let installed = false;

function serializeContext(page: PageType, context: unknown): Record<string, unknown> | undefined {
  if (!context || typeof context !== "object") return undefined;
  const ctx = context as Record<string, unknown>;
  switch (page) {
    case Page.ScriptEditor: {
      const files = ctx.files;
      const entries =
        files instanceof Map
          ? [...(files as Map<string, string>).entries()]
          : Array.isArray(files)
            ? files
            : [];
      return { files: entries, options: ctx.options ?? {} };
    }
    case Page.Faction:
    case Page.FactionAugmentations: {
      const faction = ctx.faction as { name?: unknown } | undefined;
      return typeof faction?.name === "string" ? { factionName: faction.name } : undefined;
    }
    case Page.Location: {
      const location = ctx.location as { name?: unknown } | undefined;
      return typeof location?.name === "string" ? { locationName: location.name } : undefined;
    }
    case Page.ActiveScripts:
      return typeof ctx.serverName === "string" ? { serverName: ctx.serverName } : undefined;
    case Page.Options:
      return typeof ctx.tab === "string" ? { tab: ctx.tab } : undefined;
    case Page.Documentation:
      return typeof ctx.docPage === "string" ? { docPage: ctx.docPage } : undefined;
    case Page.BitVerse:
      return { flume: !!ctx.flume, quick: !!ctx.quick };
    case Page.CustomPage:
      // React elements / arbitrary custom pages cannot cross the JSON
      // boundary; skip the event rather than sending unserializable data.
      return undefined;
    default:
      return undefined;
  }
}

export function installHeadlessRouter(): void {
  if (installed) return;
  installed = true;
  setRouter({
    page: () => currentPage,
    allowRouting: () => {
      // Headless commands are always allowed to request routing; the original
      // UI guard only exists while a client is mid-transition.
    },
    hidingMessages: () => false,
    toPage: ((page: PageType, context?: unknown) => {
      currentPage = page;
      const serialized = serializeContext(page, context);
      if (page === Page.CustomPage) return;
      ServerEvents.emit({ type: "navigate", page, context: serialized });
    }) as IRouter["toPage"],
    back: () => {
      // The client keeps its own page history; server-side commands do not
      // need to pop routes. Navigating to Terminal as the historical default
      // would be wrong, so treat back as a no-op.
    },
  });
}

export function getHeadlessServerPage(): PageType {
  return currentPage;
}
