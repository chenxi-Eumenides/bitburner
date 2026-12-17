/**
 * Phase-2 server-side action registry: Corporation.
 *
 * Handlers receive plain JSON arguments from the client, resolve the real
 * game objects here and delegate to the original helpers/methods.
 */
import type { ActionHandler } from "./world";
import type { CorpMaterialName, CorpResearchName, CorpSmartSupplyOption } from "@nsdefs";
import type { PositiveInteger } from "../../types";

import { Player } from "@player";
import {
  CityName,
  CorpEmployeeJob,
  CorpUnlockName,
  CorpUpgradeName,
  FactionName,
  IndustryType,
} from "@enums";

import type { Corporation } from "../../Corporation/Corporation";
import type { Division } from "../../Corporation/Division";
import type { Material } from "../../Corporation/Material";
import type { OfficeSpace } from "../../Corporation/OfficeSpace";
import type { Product } from "../../Corporation/Product";
import type { Warehouse } from "../../Corporation/Warehouse";
import * as CorpActions from "../../Corporation/Actions";

import { requireBoolean, requireInteger, requireNumber, requireString } from "./helpers";

// ---------------------------------------------------------------------------
// Corporation helpers
// ---------------------------------------------------------------------------

function getCorp(): Corporation {
  const corp = Player.corporation;
  if (!corp) throw new Error("Player does not own a corporation");
  return corp;
}

function getDivision(corp: Corporation, divisionName: unknown): Division {
  const name = requireString(divisionName, "divisionName");
  const division = corp.divisions.get(name);
  if (!division) throw new Error(`Unknown corporation division: ${name}`);
  return division;
}

function getOffice(division: Division, cityName: unknown): OfficeSpace {
  const city = requireString(cityName, "city") as CityName;
  const office = division.offices[city];
  if (!office) throw new Error(`No office in ${division.name} at ${city}`);
  return office;
}

function getWarehouse(division: Division, cityName: unknown): Warehouse {
  const city = requireString(cityName, "city") as CityName;
  const warehouse = division.warehouses[city];
  if (!warehouse) throw new Error(`No warehouse in ${division.name} at ${city}`);
  return warehouse;
}

function getMaterial(division: Division, cityName: unknown, materialName: unknown): Material {
  const warehouse = getWarehouse(division, cityName);
  const name = requireString(materialName, "materialName") as CorpMaterialName;
  const material = warehouse.materials[name];
  if (!material) throw new Error(`Unknown material ${name} in ${division.name} at ${warehouse.city}`);
  return material;
}

function getProduct(division: Division, productName: unknown): Product {
  const name = requireString(productName, "productName");
  const product = division.products.get(name);
  if (!product) throw new Error(`Unknown product ${name} in ${division.name}`);
  return product;
}

// ---------------------------------------------------------------------------
// Action registry
// ---------------------------------------------------------------------------

export const actions: Record<string, ActionHandler> = {
  "corp.createCorporation": (corporationName: unknown, selfFund: unknown, restart: unknown) =>
    CorpActions.createCorporation(
      requireString(corporationName, "corporationName"),
      requireBoolean(selfFund, "selfFund"),
      requireBoolean(restart, "restart"),
    ),

  "corp.createDivision": (industry: unknown, name: unknown) => {
    const corp = getCorp();
    CorpActions.createDivision(
      corp,
      requireString(industry, "industry") as IndustryType,
      requireString(name, "name"),
    );
    return true;
  },

  "corp.removeDivision": (divisionName: unknown) => {
    const corp = getCorp();
    return CorpActions.removeDivision(corp, requireString(divisionName, "divisionName"));
  },

  "corp.purchaseOffice": (divisionName: unknown, city: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    CorpActions.purchaseOffice(corp, division, requireString(city, "city") as CityName);
    return true;
  },

  "corp.issueDividends": (rate: unknown) => {
    const corp = getCorp();
    CorpActions.issueDividends(corp, requireNumber(rate, "rate"));
    return true;
  },

  "corp.goPublic": (numShares: unknown) => {
    const corp = getCorp();
    CorpActions.goPublic(corp, requireNumber(numShares, "numShares"));
    return true;
  },

  "corp.issueNewShares": (amount: unknown) => {
    const corp = getCorp();
    return CorpActions.issueNewShares(corp, requireNumber(amount, "amount"));
  },

  "corp.acceptInvestmentOffer": () => {
    const corp = getCorp();
    CorpActions.acceptInvestmentOffer(corp);
    return true;
  },

  "corp.sellMaterial": (
    divisionName: unknown,
    city: unknown,
    materialName: unknown,
    amount: unknown,
    price: unknown,
  ) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const material = getMaterial(division, city, materialName);
    CorpActions.sellMaterial(material, String(amount ?? ""), String(price ?? ""));
    return true;
  },

  "corp.sellProduct": (
    divisionName: unknown,
    productName: unknown,
    city: unknown,
    amount: unknown,
    price: unknown,
    all: unknown,
  ) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const product = getProduct(division, productName);
    CorpActions.sellProduct(
      product,
      requireString(city, "city") as CityName,
      String(amount ?? ""),
      String(price ?? ""),
      Boolean(all),
    );
    return true;
  },

  "corp.setSmartSupply": (divisionName: unknown, city: unknown, enabled: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const warehouse = getWarehouse(division, city);
    CorpActions.setSmartSupply(warehouse, requireBoolean(enabled, "enabled"));
    return true;
  },

  "corp.setSmartSupplyOption": (
    divisionName: unknown,
    city: unknown,
    materialName: unknown,
    option: unknown,
  ) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const warehouse = getWarehouse(division, city);
    const name = requireString(materialName, "materialName") as CorpMaterialName;
    const material = warehouse.materials[name];
    if (!material) throw new Error(`Unknown material ${name}`);
    const optionValue = requireString(option, "option");
    if (optionValue !== "none" && optionValue !== "leftovers" && optionValue !== "imports") {
      throw new Error(`Invalid smart supply option: ${optionValue}`);
    }
    CorpActions.setSmartSupplyOption(warehouse, material, optionValue as CorpSmartSupplyOption);
    return true;
  },

  "corp.buyMaterial": (divisionName: unknown, city: unknown, materialName: unknown, amount: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const material = getMaterial(division, city, materialName);
    CorpActions.buyMaterial(division, material, requireNumber(amount, "amount"));
    return true;
  },

  "corp.clearBuyMaterial": (divisionName: unknown, city: unknown, materialName: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const material = getMaterial(division, city, materialName);
    material.buyAmount = 0;
    return true;
  },

  "corp.bulkPurchase": (divisionName: unknown, city: unknown, materialName: unknown, amount: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const warehouse = getWarehouse(division, city);
    const material = getMaterial(division, city, materialName);
    CorpActions.bulkPurchase(corp, division, warehouse, material, requireNumber(amount, "amount"));
    return true;
  },

  "corp.sellShares": (numShares: unknown) => {
    const corp = getCorp();
    return CorpActions.sellShares(corp, requireNumber(numShares, "numShares"));
  },

  "corp.buyBackShares": (numShares: unknown) => {
    const corp = getCorp();
    return CorpActions.buyBackShares(corp, requireNumber(numShares, "numShares"));
  },

  "corp.upgradeOfficeSize": (divisionName: unknown, city: unknown, increase: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const office = getOffice(division, city);
    const amount = requireInteger(increase, "increase");
    if (amount <= 0) throw new Error("increase must be a positive integer");
    CorpActions.upgradeOfficeSize(corp, office, amount as PositiveInteger);
    return true;
  },

  "corp.buyTea": (divisionName: unknown, city: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    return CorpActions.buyTea(corp, getOffice(division, city));
  },

  "corp.throwParty": (divisionName: unknown, city: unknown, costPerEmployee: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const office = getOffice(division, city);
    return CorpActions.throwParty(corp, office, requireNumber(costPerEmployee, "costPerEmployee"));
  },

  "corp.purchaseWarehouse": (divisionName: unknown, city: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    CorpActions.purchaseWarehouse(corp, division, requireString(city, "city") as CityName);
    return true;
  },

  "corp.upgradeWarehouse": (divisionName: unknown, city: unknown, amount: unknown = 1) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const warehouse = getWarehouse(division, city);
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) throw new Error("amount must be a positive number");
    CorpActions.upgradeWarehouse(corp, division, warehouse, amt);
    return true;
  },

  "corp.hireAdVert": (divisionName: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    CorpActions.hireAdVert(corp, division);
    return true;
  },

  "corp.makeProduct": (
    divisionName: unknown,
    city: unknown,
    productName: unknown,
    designInvest: unknown,
    marketingInvest: unknown,
  ) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    CorpActions.makeProduct(
      corp,
      division,
      requireString(city, "city") as CityName,
      requireString(productName, "productName"),
      requireNumber(designInvest, "designInvest"),
      requireNumber(marketingInvest, "marketingInvest"),
    );
    return true;
  },

  "corp.research": (divisionName: unknown, researchName: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    CorpActions.research(division, requireString(researchName, "researchName") as CorpResearchName);
    return true;
  },

  "corp.exportMaterial": (
    targetDivisionName: unknown,
    targetCity: unknown,
    sourceDivisionName: unknown,
    sourceCity: unknown,
    materialName: unknown,
    amount: unknown,
  ) => {
    const corp = getCorp();
    const targetDivision = getDivision(corp, targetDivisionName);
    const sourceDivision = getDivision(corp, sourceDivisionName);
    const material = getMaterial(sourceDivision, sourceCity, materialName);
    CorpActions.exportMaterial(
      targetDivision,
      requireString(targetCity, "targetCity") as CityName,
      material,
      String(amount ?? ""),
    );
    return true;
  },

  "corp.removeExport": (
    sourceDivisionName: unknown,
    sourceCity: unknown,
    materialName: unknown,
    targetDivisionName: unknown,
    targetCity: unknown,
    amount: unknown = undefined,
  ) => {
    const corp = getCorp();
    const sourceDivision = getDivision(corp, sourceDivisionName);
    const material = getMaterial(sourceDivision, sourceCity, materialName);
    const targetDiv = requireString(targetDivisionName, "targetDivisionName");
    const targetCityName = requireString(targetCity, "targetCity") as CityName;
    if (amount === undefined || amount === null) {
      CorpActions.cancelExportMaterial(targetDiv, targetCityName, material);
      return true;
    }
    const amountString = String(amount);
    const index = material.exports.findIndex(
      (exp) => exp.division === targetDiv && exp.city === targetCityName && exp.amount === amountString,
    );
    if (index === -1) return false;
    material.exports.splice(index, 1);
    return true;
  },

  "corp.limitProductProduction": (
    divisionName: unknown,
    productName: unknown,
    city: unknown,
    quantity: unknown,
  ) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const product = getProduct(division, productName);
    CorpActions.limitProductProduction(
      product,
      requireString(city, "city") as CityName,
      requireNumber(quantity, "quantity"),
    );
    return true;
  },

  "corp.limitMaterialProduction": (
    divisionName: unknown,
    city: unknown,
    materialName: unknown,
    quantity: unknown,
  ) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const material = getMaterial(division, city, materialName);
    CorpActions.limitMaterialProduction(material, requireNumber(quantity, "quantity"));
    return true;
  },

  "corp.setMaterialMarketTA1": (divisionName: unknown, city: unknown, materialName: unknown, on: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const material = getMaterial(division, city, materialName);
    CorpActions.setMaterialMarketTA1(material, requireBoolean(on, "on"));
    return true;
  },

  "corp.setMaterialMarketTA2": (divisionName: unknown, city: unknown, materialName: unknown, on: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const material = getMaterial(division, city, materialName);
    CorpActions.setMaterialMarketTA2(material, requireBoolean(on, "on"));
    return true;
  },

  "corp.setProductMarketTA1": (divisionName: unknown, productName: unknown, on: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const product = getProduct(division, productName);
    CorpActions.setProductMarketTA1(product, requireBoolean(on, "on"));
    return true;
  },

  "corp.setProductMarketTA2": (divisionName: unknown, productName: unknown, on: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const product = getProduct(division, productName);
    CorpActions.setProductMarketTA2(product, requireBoolean(on, "on"));
    return true;
  },

  "corp.bribe": (fundsForBribing: unknown, factionName: unknown) => {
    const corp = getCorp();
    const name = requireString(factionName, "factionName") as FactionName;
    return CorpActions.bribe(corp, requireNumber(fundsForBribing, "fundsForBribing"), name);
  },

  "corp.purchaseUpgrade": (upgradeName: unknown, amount: unknown = 1) => {
    const corp = getCorp();
    return corp.purchaseUpgrade(
      requireString(upgradeName, "upgradeName") as CorpUpgradeName,
      requireInteger(amount, "amount"),
    );
  },

  "corp.purchaseUnlock": (unlockName: unknown) => {
    const corp = getCorp();
    return corp.purchaseUnlock(requireString(unlockName, "unlockName") as CorpUnlockName);
  },

  "corp.hireEmployee": (divisionName: unknown, city: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const office = getOffice(division, city);
    return office.hireRandomEmployee(CorpEmployeeJob.Unassigned);
  },

  "corp.autoAssignJob": (divisionName: unknown, city: unknown, jobName: unknown, target: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    const office = getOffice(division, city);
    const job = requireString(jobName, "job") as CorpEmployeeJob;
    if (!Object.values(CorpEmployeeJob).includes(job) || job === CorpEmployeeJob.Unassigned) {
      throw new Error(`Invalid corporation employee job: ${job}`);
    }
    return office.autoAssignJob(job, requireInteger(target, "target"));
  },

  "corp.discontinueProduct": (divisionName: unknown, productName: unknown) => {
    const corp = getCorp();
    const division = getDivision(corp, divisionName);
    division.discontinueProduct(requireString(productName, "productName"));
    return true;
  },

  "corp.getStarterGuide": () => {
    const corp = getCorp();
    corp.getStarterGuide();
    return true;
  },
};
