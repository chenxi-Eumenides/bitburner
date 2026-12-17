/**
 * Phase-2 server-side action registry: world / player helpers.
 * Owned by the world-client migration lane. Each entry maps a client action
 * name to original game functions executed inside the engine FIFO.
 *
 * Arguments arrive as plain JSON values from the client. Handlers resolve the
 * real game objects in the server engine, delegate to the original
 * functions/methods and only return JSON-serializable values.
 */
import { Player } from "@player";
import {
  AugmentationName,
  CityName,
  CompanyName,
  CompletedProgramName,
  CrimeType,
  FactionName,
  GymType,
  JobName,
  LocationName,
  ToastVariant,
  UniversityClassType,
} from "@enums";
import type { AchievementId } from "../../Achievements/Types";
import { applyAugmentation } from "../../Augmentation/AugmentationHelpers";
import { Augmentations } from "../../Augmentation/Augmentations";
import { canAccessBitNodeFeature, knowAboutBitverse } from "../../BitNode/BitNodeUtils";
import { Companies } from "../../Company/Companies";
import { CompanyPositions } from "../../Company/CompanyPositions";
import { CONSTANTS } from "../../Constants";
import { Crimes } from "../../Crime/Crimes";
import { buyAllDarkwebItems, buyDarkwebItem } from "../../DarkWeb/DarkWeb";
import { DarknetConstants } from "../../DarkNet/Constants";
import { getDarkscapeNavigator } from "../../DarkNet/effects/effects";
import { Factions } from "../../Faction/Factions";
import { hasAugmentationPrereqs, joinFaction } from "../../Faction/FactionHelpers";
import { HacknetNode } from "../../Hacknet/HacknetNode";
import { HacknetServer } from "../../Hacknet/HacknetServer";
import { getHospitalizationCost } from "../../Hospital/Hospital";
import { Locations } from "../../Locations/Locations";
import { GraftableAugmentation } from "../../PersonObjects/Grafting/GraftableAugmentation";
import { Programs } from "../../Programs/Programs";
import { GetServer } from "../../Server/AllServers";
import { getTorRouter } from "../../Server/ServerHelpers";
import {
  purchaseRamForHomeComputer,
  purchaseServer,
  renameCloudServer,
  upgradeCloudServer,
} from "../../Server/ServerPurchases";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { formatMoney } from "../../ui/formatNumber";
import { N00dles } from "../../utils/helpers/N00dles";
import { ClassWork } from "../../Work/ClassWork";
import { CompanyWork } from "../../Work/CompanyWork";
import { CreateProgramWork, isCreateProgramWork } from "../../Work/CreateProgramWork";
import { GraftingWork } from "../../Work/GraftingWork";
import { Exploit } from "../../Exploits/Exploit";

export type ActionHandler = (...args: any[]) => unknown | Promise<unknown>;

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

function requireEnumValue<T extends string>(value: unknown, allowed: Record<string, T>, label: string): T {
  const str = requireString(value, label);
  if (!(Object.values(allowed) as string[]).includes(str)) {
    throw new Error(`Unknown ${label}: ${str}`);
  }
  return str as T;
}

function requireLocation(locationName: unknown) {
  const name = requireString(locationName, "locationName");
  const location = Locations[name];
  if (!location) throw new Error(`Unknown location: ${name}`);
  return location;
}

function requireCompany(companyName: unknown) {
  const name = requireString(companyName, "companyName") as CompanyName;
  const company = Companies[name];
  if (!company) throw new Error(`Unknown company: ${name}`);
  return company;
}

export const actions: Record<string, ActionHandler> = {
  // -------------------------------------------------------------------------
  // Servers / tech vendor purchases
  // -------------------------------------------------------------------------
  "world.purchaseServer": (hostname: unknown, ram: unknown) => {
    if (typeof hostname !== "string") throw new Error("hostname must be a string");
    purchaseServer(hostname, requireNumber(ram, "ram"));
    return true;
  },
  "world.purchaseHomeRam": () => {
    purchaseRamForHomeComputer();
    return true;
  },
  "world.purchaseHomeCores": () => {
    const homeComputer = Player.getHomeComputer();
    if (Player.bitNodeOptions.restrictHomePCUpgrade || homeComputer.cpuCores >= 8) return false;
    const cost = Player.getUpgradeHomeCoresCost();
    if (!Player.canAfford(cost)) return false;
    Player.loseMoney(cost, "servers");
    homeComputer.cpuCores++;
    return true;
  },
  "world.upgradeCloudServer": (hostname: unknown, ram: unknown) => {
    upgradeCloudServer(requireString(hostname, "hostname"), requireNumber(ram, "ram"));
    return true;
  },
  "world.renameCloudServer": (hostname: unknown, newName: unknown) => {
    renameCloudServer(requireString(hostname, "hostname"), requireString(newName, "newName"));
    return true;
  },
  "world.purchaseTor": () => {
    if (Player.hasTorRouter()) {
      dialogBoxCreate(`You already have a TOR Router!`);
      return false;
    }
    if (!Player.canAfford(CONSTANTS.TorRouterCost)) {
      dialogBoxCreate("You cannot afford to purchase the TOR router!");
      return false;
    }
    Player.loseMoney(CONSTANTS.TorRouterCost, "other");
    getTorRouter();
    dialogBoxCreate(
      "You have purchased a TOR router!\n" +
        "You now have access to the dark web from your home computer.\n" +
        `Use the "buy" command in the terminal to purchase programs.`,
    );
    return true;
  },

  // -------------------------------------------------------------------------
  // Dark web / darknet purchases
  // -------------------------------------------------------------------------
  "world.buyDarkwebItem": (itemName: unknown) => {
    buyDarkwebItem(requireString(itemName, "itemName"));
    return true;
  },
  "world.buyAllDarkwebItems": () => {
    buyAllDarkwebItems();
    return true;
  },
  "world.buyDarkscapeNavigator": () => {
    if (Player.money < DarknetConstants.DarkscapeNavigatorDiscountedPrice) {
      return {
        success: false,
        message: `You don't have enough money to buy ${CompletedProgramName.darkscape}`,
      };
    }
    Player.loseMoney(DarknetConstants.DarkscapeNavigatorDiscountedPrice, "other");
    getDarkscapeNavigator();
    return {
      success: true,
      message: `You bought ${CompletedProgramName.darkscape} for ${formatMoney(
        DarknetConstants.DarkscapeNavigatorDiscountedPrice,
      )}.`,
    };
  },

  // -------------------------------------------------------------------------
  // Locations / hospital / travel
  // -------------------------------------------------------------------------
  "world.gotoLocation": (to: unknown) => {
    const locationName = requireString(to, "locationName") as LocationName;
    return Player.gotoLocation(locationName);
  },
  "world.travel": (dest: unknown) => {
    const city = requireEnumValue(dest, CityName, "city");
    return Player.travel(city);
  },
  "world.hospitalHeal": () => {
    if (Player.hp.current < 0) {
      Player.hp.current = 0;
    }
    if (Player.hp.current >= Player.hp.max) {
      return { healed: false };
    }
    const cost = getHospitalizationCost();
    Player.loseMoney(cost, "hospitalization");
    Player.hp.current = Player.hp.max;
    return { healed: true, cost };
  },
  "world.initInfiltration": (locationName: unknown) => {
    const location = requireLocation(locationName);
    Player.initInfiltration(location);
    return true;
  },

  // -------------------------------------------------------------------------
  // Jobs
  // -------------------------------------------------------------------------
  "world.applyForJob": (companyName: unknown, positionName: unknown) => {
    const company = requireCompany(companyName);
    const name = requireString(positionName, "positionName") as JobName;
    const position = CompanyPositions[name];
    if (!position) throw new Error(`Unknown company position: ${name}`);
    return Player.applyForJob(company, position);
  },
  "world.quitJob": (companyName: unknown, suppressDialog: unknown = false) => {
    const name = requireString(companyName, "companyName") as CompanyName;
    Player.quitJob(name, Boolean(suppressDialog));
    return true;
  },

  // -------------------------------------------------------------------------
  // Work / focus
  // -------------------------------------------------------------------------
  "world.finishWork": (cancelled: unknown, suppressDialog: unknown = false) => {
    Player.finishWork(Boolean(cancelled), Boolean(suppressDialog));
    return true;
  },
  "world.startFocusing": () => {
    Player.startFocusing();
    return true;
  },
  "world.stopFocusing": () => {
    Player.stopFocusing();
    return true;
  },
  "world.startGymWork": (locationName: unknown, stat: unknown) => {
    const location = requireLocation(locationName);
    const classType = requireEnumValue(stat, GymType, "gym stat");
    Player.startWork(new ClassWork({ classType, location: location.name, singularity: false }));
    Player.startFocusing();
    return true;
  },
  "world.startUniversityWork": (locationName: unknown, classType: unknown) => {
    const location = requireLocation(locationName);
    const type = requireEnumValue(classType, UniversityClassType, "university class");
    Player.startWork(new ClassWork({ classType: type, location: location.name, singularity: false }));
    Player.startFocusing();
    return true;
  },
  "world.startCompanyWork": (companyName: unknown) => {
    const company = requireCompany(companyName);
    if (!Player.jobs[company.name]) {
      throw new Error(`You do not have a job at ${company.name}.`);
    }
    Player.startWork(new CompanyWork({ singularity: false, companyName: company.name }));
    Player.startFocusing();
    return true;
  },
  "world.startProgramWork": (programName: unknown) => {
    const name = requireString(programName, "programName") as CompletedProgramName;
    const program = Programs[name];
    if (!program || !program.create) throw new Error(`Cannot create program: ${name}`);
    if (isCreateProgramWork(Player.currentWork)) {
      Player.finishWork(true);
    }
    Player.startWork(new CreateProgramWork({ singularity: false, programName: name }));
    Player.startFocusing();
    return true;
  },
  "world.commitCrime": (crimeType: unknown) => {
    const type = requireEnumValue(crimeType, CrimeType, "crimeType");
    const crime = Crimes[type];
    if (!crime) throw new Error(`Unknown crime type: ${type}`);
    crime.commit();
    Player.startFocusing();
    return true;
  },
  "world.startGraftingWork": (augmentationName: unknown) => {
    const name = requireString(augmentationName, "augmentationName") as AugmentationName;
    const augmentation = Augmentations[name];
    if (!augmentation) throw new Error(`Unknown augmentation: ${name}`);
    const graftable = new GraftableAugmentation(augmentation);
    if (Player.city !== CityName.NewTokyo) {
      throw new Error("You must be in New Tokyo to begin grafting an augmentation.");
    }
    if (Player.money < graftable.cost) {
      throw new Error("You do not have enough money.");
    }
    if (!hasAugmentationPrereqs(augmentation)) {
      throw new Error("You do not have the pre-requisites augmentations.");
    }
    Player.startWork(new GraftingWork({ augmentation: name, singularity: false }));
    Player.startFocusing();
    return true;
  },

  // -------------------------------------------------------------------------
  // Special locations
  // -------------------------------------------------------------------------
  "world.acceptStaneksGift": () => {
    const faction = Factions[FactionName.ChurchOfTheMachineGod];
    if (!Player.factions.includes(FactionName.ChurchOfTheMachineGod)) {
      joinFaction(faction);
    }
    if (
      !Player.augmentations.some((a) => a.name === AugmentationName.StaneksGift1) &&
      !Player.queuedAugmentations.some((a) => a.name === AugmentationName.StaneksGift1)
    ) {
      applyAugmentation({ name: AugmentationName.StaneksGift1, level: 1 });
    }
    return true;
  },
  "world.eatNoodles": () => {
    SnackbarEvents.emit("You ate some delicious noodles and feel refreshed", ToastVariant.SUCCESS, 2000);
    N00dles(); // This is the true power of the noodles.
    if (knowAboutBitverse()) {
      Player.giveExploit(Exploit.N00dles);
    }
    if (canAccessBitNodeFeature(5)) {
      Player.exp.intelligence *= 1.0000000000000002;
    }
    Player.exp.hacking *= 1.0000000000000002;
    Player.exp.strength *= 1.0000000000000002;
    Player.exp.defense *= 1.0000000000000002;
    Player.exp.agility *= 1.0000000000000002;
    Player.exp.dexterity *= 1.0000000000000002;
    Player.exp.charisma *= 1.0000000000000002;
    for (const node of Player.hacknetNodes) {
      if (node instanceof HacknetNode) {
        Player.gainMoney(node.moneyGainRatePerSecond * 0.001, "other");
      } else {
        const server = GetServer(node);
        if (!(server instanceof HacknetServer)) throw new Error(`Server ${node} is not a hacknet server.`);
        Player.hashManager.storeHashes(server.hashRate * 0.001);
      }
    }
    if (Player.bladeburner) {
      Player.bladeburner.rank += 0.00001;
    }
    if (Player.corporation) {
      Player.corporation.gainFunds(Player.corporation.revenue * 0.000001, "glitch in reality");
    }
    return true;
  },
  "world.giveAchievement": (achievementId: unknown) => {
    const id = requireString(achievementId, "achievementId") as AchievementId;
    Player.giveAchievement(id);
    return true;
  },
  "world.giveExploit": (exploit: unknown) => {
    const id = requireString(exploit, "exploit") as Exploit;
    Player.giveExploit(id);
    return true;
  },
};
