import type { SaveData } from "../types";
import { decodeSaveData } from "../utils/SaveDataUtils";
import { isObject, validateSaveData } from "../utils/TypeAssertion";

/**
 * Complete, side-effect-free validation of official SaveData. Shared by
 * game.import, startup loading and snapshot recovery so that all paths accept
 * exactly the same saves.
 *
 * It decodes the outer SaveData (gzip bytes or base64 text), parses the
 * BitburnerSaveObject envelope, checks the mandatory module fields and makes
 * sure every mandatory module payload is parseable JSON.
 */

const MANDATORY_MODULE_KEYS = [
  "PlayerSave",
  "AllServersSave",
  "CompaniesSave",
  "FactionsSave",
  "AliasesSave",
  "GlobalAliasesSave",
] as const;

const OPTIONAL1_MODULE_KEYS = ["StaneksGiftSave", "StockMarketSave"] as const;
const OPTIONAL2_MODULE_KEYS = ["SettingsSave", "LastExportBonus", "AllGangsSave", "VersionSave"] as const;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function validateSaveDataComplete(saveData: SaveData): Promise<void> {
  const validationResult = validateSaveData(saveData);
  if (!validationResult.success) {
    throw new Error(`Invalid save data: ${validationResult.message}`);
  }
  if (typeof saveData === "string" && saveData.startsWith(`{"ctor"`)) {
    throw new Error(
      "The save data is invalid. You must import the original save file. If it's a .gz file, don't decompress it.",
    );
  }

  let decoded: string;
  try {
    decoded = await decodeSaveData(saveData);
  } catch (error) {
    throw new Error(`The save data cannot be decoded: ${errorMessage(error)}`);
  }
  if (!decoded) throw new Error("The save data cannot be decoded.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch (error) {
    throw new Error(`The decoded save data is not valid JSON: ${errorMessage(error)}`);
  }
  if (
    !isObject(parsed) ||
    parsed.ctor !== "BitburnerSaveObject" ||
    !isObject(parsed.data) ||
    typeof parsed.data.PlayerSave !== "string"
  ) {
    throw new Error("The parsed save data is not valid.");
  }

  const data = parsed.data;
  for (const key of MANDATORY_MODULE_KEYS) {
    if (typeof data[key] !== "string") {
      throw new Error(`Save data contains invalid data. Value of ${key} is not a string.`);
    }
  }
  for (const key of OPTIONAL1_MODULE_KEYS) {
    if (Object.hasOwn(data, key) && typeof data[key] !== "string") {
      throw new Error(`Save data contains invalid data. Value of ${key} is not a string.`);
    }
  }
  for (const key of OPTIONAL2_MODULE_KEYS) {
    if (Object.hasOwn(data, key) && typeof data[key] !== "string") {
      throw new Error(`Save data contains invalid data. Value of ${key} is not a string.`);
    }
  }

  for (const key of MANDATORY_MODULE_KEYS) {
    const moduleString = data[key] as string;
    let moduleValue: unknown;
    try {
      moduleValue = JSON.parse(moduleString);
    } catch (error) {
      throw new Error(`Save data contains invalid ${key}: ${errorMessage(error)}`);
    }
    if (key === "PlayerSave" && !isObject(moduleValue)) {
      throw new Error("Save data contains invalid PlayerSave: expected an object.");
    }
    if (key === "AllServersSave") {
      if (!isObject(moduleValue)) {
        throw new Error("Save data contains invalid AllServersSave: expected an object.");
      }
      if (Object.keys(moduleValue).length === 0) {
        throw new Error("Save data contains invalid AllServersSave: server list is empty.");
      }
    }
  }
}
