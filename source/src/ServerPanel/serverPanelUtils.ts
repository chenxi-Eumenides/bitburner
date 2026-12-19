import { GetAllServers } from "../Server/AllServers";
import type { BaseServer } from "../Server/BaseServer";
import { DarknetServer } from "../Server/DarknetServer";
import { SpecialServers } from "../Server/data/SpecialServers";
import type { RunningScript } from "../Script/RunningScript";
import { Settings } from "../Settings/Settings";

export type ServerSortKey = "name" | "ram" | "hacking" | "scripts" | "category";

export type ServerCategory = "home" | "purchased" | "rooted" | "darknet";

export type ServerPanelFilter = "all" | "purchased" | "rooted" | "darknet";

export interface ServerPanelEntry {
  server: BaseServer;
  runningScripts: RunningScript[];
  runningCount: number;
  ramPercent: number;
}

/** Servers the player has admin rights on: home, purchased, rooted and darknet servers. */
export function getServerPanelServers(): BaseServer[] {
  return GetAllServers(true).filter((server) => server.hasAdminRights && !server.isHacknetServer);
}

export function getServerCategory(server: BaseServer): ServerCategory {
  if (server.hostname === SpecialServers.Home) return "home";
  if (server instanceof DarknetServer) return "darknet";
  if (server.purchasedByPlayer) return "purchased";
  return "rooted";
}

export function filterServerPanelServers(servers: BaseServer[], filter: ServerPanelFilter): BaseServer[] {
  if (filter === "all") return servers;
  return servers.filter((server) => getServerCategory(server) === filter);
}

const CATEGORY_ORDER: Record<ServerCategory, number> = {
  home: 0,
  purchased: 1,
  rooted: 2,
  darknet: 3,
};

/** Flatten runningScriptMap (filename key -> pid map) into a list of running script instances. */
export function getRunningScripts(server: BaseServer): RunningScript[] {
  const scripts: RunningScript[] = [];
  for (const byPid of server.runningScriptMap.values()) {
    for (const script of byPid.values()) {
      scripts.push(script);
    }
  }
  return scripts;
}

export function getRamPercent(server: BaseServer): number {
  if (!server.maxRam || server.maxRam <= 0) return 0;
  return (server.ramUsed / server.maxRam) * 100;
}

export function formatPercentText(percent: number): string {
  if (!Number.isFinite(percent)) return "0";
  const rounded = percent.toFixed(1).replace(/\.0$/, "");
  return rounded;
}

export type RamUsageLevel = "normal" | "warning" | "full";

export function getRamUsageLevel(percent: number): RamUsageLevel {
  if (percent >= 99.5) return "full";
  if (percent >= 80) return "warning";
  return "normal";
}

export function ramUsageColor(percent: number): string {
  switch (getRamUsageLevel(percent)) {
    case "full":
      return Settings.theme.error;
    case "warning":
      return Settings.theme.warning;
    default:
      return Settings.theme.success;
  }
}

export function getServerTypeLabel(server: BaseServer): string {
  switch (getServerCategory(server)) {
    case "home":
      return "家用电脑";
    case "purchased":
      return "已购买";
    case "darknet":
      return "暗网";
    case "rooted":
    default:
      return "已 root";
  }
}

export function formatOptionalNumber(value: number | undefined | null, zeroAsMissing = false): string {
  if (value === undefined || value === null) return "—";
  if (zeroAsMissing && value === 0) return "—";
  return String(value);
}

export function formatStatNumber(value: number | undefined | null): string {
  if (value === undefined || value === null) return "—";
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 100) / 100);
}

export function buildServerPanelEntries(servers: BaseServer[], sortKey: ServerSortKey): ServerPanelEntry[] {
  const entries: ServerPanelEntry[] = servers.map((server) => {
    const runningScripts = getRunningScripts(server);
    return {
      server,
      runningScripts,
      runningCount: runningScripts.length,
      ramPercent: getRamPercent(server),
    };
  });

  entries.sort((a, b) => {
    const aHome = a.server.hostname === SpecialServers.Home;
    const bHome = b.server.hostname === SpecialServers.Home;
    if (aHome && bHome) return 0;
    if (aHome) return -1;
    if (bHome) return 1;

    let result = 0;
    switch (sortKey) {
      case "category":
        result = CATEGORY_ORDER[getServerCategory(a.server)] - CATEGORY_ORDER[getServerCategory(b.server)];
        break;
      case "name":
        result = a.server.hostname.localeCompare(b.server.hostname);
        break;
      case "hacking":
        result = (b.server.requiredHackingSkill ?? 0) - (a.server.requiredHackingSkill ?? 0);
        break;
      case "scripts":
        result = b.runningCount - a.runningCount;
        break;
      case "ram":
      default:
        result = b.ramPercent - a.ramPercent;
        break;
    }
    if (result !== 0) return result;
    return a.server.hostname.localeCompare(b.server.hostname);
  });

  return entries;
}
