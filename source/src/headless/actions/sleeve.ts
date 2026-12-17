/**
 * Phase-2 server-side action registry: Sleeves.
 *
 * Handlers receive plain JSON arguments from the client, resolve the real
 * game objects here and delegate to the original helpers/methods.
 */
import type { ActionHandler } from "./world";

import { Player } from "@player";
import {
  AugmentationName,
  CityName,
  CompanyName,
  CrimeType,
  FactionName,
  FactionWorkType,
  GymType,
  UniversityClassType,
} from "@enums";

import * as SleeveCovenantPurchases from "../../PersonObjects/Sleeve/SleeveCovenantPurchases";
import { Augmentations } from "../../Augmentation/Augmentations";

import { requireInteger, requireString } from "./helpers";

// ---------------------------------------------------------------------------
// Sleeve helpers
// ---------------------------------------------------------------------------

function getSleeve(indexValue: unknown) {
  const index = requireInteger(indexValue, "sleeveIndex");
  if (index < 0 || index >= Player.sleeves.length) {
    throw new Error(`Invalid sleeve index: ${index}`);
  }
  return Player.sleeves[index];
}

// ---------------------------------------------------------------------------
// Action registry
// ---------------------------------------------------------------------------

export const actions: Record<string, ActionHandler> = {
  "sleeve.stopWork": (index: unknown) => {
    getSleeve(index).stopWork();
    return true;
  },

  "sleeve.workForCompany": (index: unknown, companyName: unknown) => {
    const sleeve = getSleeve(index);
    return sleeve.workForCompany(requireString(companyName, "companyName") as CompanyName);
  },

  "sleeve.workForFaction": (index: unknown, factionName: unknown, workType: unknown) => {
    const sleeve = getSleeve(index);
    return sleeve.workForFaction(
      requireString(factionName, "factionName") as FactionName,
      requireString(workType, "workType") as FactionWorkType,
    );
  },

  "sleeve.commitCrime": (index: unknown, crimeType: unknown) => {
    const sleeve = getSleeve(index);
    sleeve.commitCrime(requireString(crimeType, "crimeType") as CrimeType);
    return true;
  },

  "sleeve.takeUniversityCourse": (index: unknown, universityName: unknown, className: unknown) => {
    const sleeve = getSleeve(index);
    return sleeve.takeUniversityCourse(
      requireString(universityName, "universityName"),
      requireString(className, "className") as UniversityClassType,
    );
  },

  "sleeve.workoutAtGym": (index: unknown, gymName: unknown, stat: unknown) => {
    const sleeve = getSleeve(index);
    return sleeve.workoutAtGym(requireString(gymName, "gymName"), requireString(stat, "stat") as GymType);
  },

  "sleeve.bladeburner": (index: unknown, action: unknown, contract: unknown = undefined) => {
    const sleeve = getSleeve(index);
    return sleeve.bladeburner(
      requireString(action, "action"),
      contract === undefined || contract === null ? undefined : String(contract),
    );
  },

  "sleeve.shockRecovery": (index: unknown) => getSleeve(index).shockRecovery(),

  "sleeve.synchronize": (index: unknown) => getSleeve(index).synchronize(),

  "sleeve.travel": (index: unknown, city: unknown) => {
    const sleeve = getSleeve(index);
    return sleeve.travel(requireString(city, "city") as CityName);
  },

  "sleeve.purchaseAugmentation": (index: unknown, augName: unknown) => {
    const sleeve = getSleeve(index);
    const name = requireString(augName, "augName") as AugmentationName;
    const augmentation = Augmentations[name];
    if (!augmentation) throw new Error(`Unknown augmentation: ${name}`);
    return sleeve.purchaseAugmentation(augmentation);
  },

  "sleeve.purchaseSleeve": () => SleeveCovenantPurchases.purchaseSleeve(),

  "sleeve.purchaseMemoryUpgrade": (index: unknown, amount: unknown) => {
    const sleeve = getSleeve(index);
    const amt = requireInteger(amount, "amount");
    return SleeveCovenantPurchases.purchaseSleeveMemoryUpgrade(sleeve, amt);
  },
};
