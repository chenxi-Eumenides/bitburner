/**
 * Phase-2 server-side action registry: factions / augmentations.
 * Owned by the faction / augmentation migration lane.
 *
 * Handlers receive plain JSON arguments from the client, resolve the real
 * game objects here and delegate to the original helpers/methods.
 */
import type { ActionHandler } from "./world";

import { Player } from "@player";
import { FactionName, FactionWorkType } from "@enums";
import { Factions } from "../../Faction/Factions";
import { joinFaction, purchaseAugmentation } from "../../Faction/FactionHelpers";
import { donate } from "../../Faction/formulas/donation";
import { installAugmentations } from "../../Augmentation/AugmentationHelpers";
import { Augmentations } from "../../Augmentation/Augmentations";
import { FactionWork } from "../../Work/FactionWork";
import { canCreateGang } from "../../Gang/helpers";
import { ShareBonusTime, pendingUIShareJobIds, startSharing } from "../../NetworkShare/Share";
import { roundToTwo } from "../../utils/helpers/roundToTwo";

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
}

function requireNumber(value: unknown, label: string): number {
  const num = Number(value);
  if (!Number.isFinite(num)) throw new Error(`${label} must be a finite number`);
  return num;
}

function getFaction(factionName: unknown) {
  const name = requireString(factionName, "factionName");
  const faction = Factions[name as FactionName];
  if (!faction) throw new Error(`Unknown faction: ${name}`);
  return faction;
}

function getAugmentation(augName: unknown) {
  const name = requireString(augName, "augName");
  const augmentation = Augmentations[name as keyof typeof Augmentations];
  if (!augmentation) throw new Error(`Unknown augmentation: ${name}`);
  return augmentation;
}

function shareRam(ram: unknown): boolean {
  const ramAmount = requireNumber(ram, "ram");
  if (ramAmount < 0) throw new Error("Invalid RAM amount.");
  const threads = Math.floor(ramAmount / 4);
  if (threads === 0) return false;
  if (!Number.isFinite(threads) || threads < 0) {
    throw new Error("Invalid RAM amount.");
  }

  const home = Player.getHomeComputer();
  const ramUsage = roundToTwo(4 * threads);
  const freeRAM = home.maxRam - home.ramUsed;
  if (ramUsage > freeRAM + 0.001) {
    throw new Error("Not enough RAM.");
  }

  home.updateRamUsed(roundToTwo(home.ramUsed + ramUsage));
  const end = startSharing(threads, home.cpuCores);
  const timer = setTimeout(() => {
    end();
    const jobId = timer as unknown as number;
    if (pendingUIShareJobIds.includes(jobId)) {
      home.updateRamUsed(roundToTwo(home.ramUsed - ramUsage));
    }
  }, ShareBonusTime);
  pendingUIShareJobIds.push(timer as unknown as number);
  return true;
}

export const actions: Record<string, ActionHandler> = {
  "faction.join": (factionName: unknown) => {
    const faction = getFaction(factionName);
    joinFaction(faction);
    return true;
  },
  "faction.purchaseAugmentation": (factionName: unknown, augName: unknown, singularity: unknown = false) => {
    const faction = getFaction(factionName);
    const augmentation = getAugmentation(augName);
    return purchaseAugmentation(faction, augmentation, Boolean(singularity));
  },
  "faction.startWork": (factionName: unknown, workType: unknown) => {
    const faction = getFaction(factionName);
    const type = requireString(workType, "workType") as FactionWorkType;
    if (!Object.values(FactionWorkType).includes(type)) {
      throw new Error(`Unknown faction work type: ${type}`);
    }
    Player.startWork(
      new FactionWork({
        singularity: false,
        faction: faction.name,
        factionWorkType: type,
      }),
    );
    Player.startFocusing();
    return true;
  },
  "faction.startGang": (factionName: unknown, isHacking: unknown) => {
    const faction = getFaction(factionName);
    const checkResult = canCreateGang(faction.name);
    if (!checkResult.success) {
      throw new Error(checkResult.message ?? "Cannot create gang.");
    }
    Player.startGang(faction.name, Boolean(isHacking));
    return true;
  },
  "faction.donate": (factionName: unknown, amount: unknown) => {
    const faction = getFaction(factionName);
    const amt = requireNumber(amount, "amount");
    return donate(amt, faction);
  },
  "faction.shareRam": (ram: unknown) => shareRam(ram),
  "augmentation.install": (force: unknown = false) => installAugmentations(Boolean(force)),
};
