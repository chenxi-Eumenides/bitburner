/**
 * Phase-2 server-side action registry: Bladeburner.
 *
 * Handlers receive plain JSON arguments from the client, resolve the real
 * game objects here and delegate to the original helpers/methods.
 */
import type { ActionHandler } from "./world";

import { Player } from "@player";
import { BladeburnerActionType, BladeburnerSkillName, CityName } from "@enums";

import { Skills as BladeburnerSkills } from "../../Bladeburner/data/Skills";

import { requireBoolean, requireInteger, requireString } from "./helpers";

// ---------------------------------------------------------------------------
// Bladeburner helpers
// ---------------------------------------------------------------------------

function getBladeburner() {
  const bladeburner = Player.bladeburner;
  if (!bladeburner) throw new Error("Player is not in the Bladeburner division");
  return bladeburner;
}

function getBladeburnerAction(bladeburner: ReturnType<typeof getBladeburner>, typeValue: unknown, nameValue: unknown) {
  const type = requireString(typeValue, "actionType") as BladeburnerActionType;
  if (!Object.values(BladeburnerActionType).includes(type)) {
    throw new Error(`Unknown Bladeburner action type: ${type}`);
  }
  const name = requireString(nameValue, "actionName");
  const action = bladeburner.getActionFromTypeAndName(type, name);
  if (!action) throw new Error(`Unknown Bladeburner action: ${type} / ${name}`);
  return action;
}

// ---------------------------------------------------------------------------
// Action registry
// ---------------------------------------------------------------------------

export const actions: Record<string, ActionHandler> = {
  "bladeburner.startAction": (actionType: unknown, actionName: unknown) => {
    const bladeburner = getBladeburner();
    const action = getBladeburnerAction(bladeburner, actionType, actionName);
    return bladeburner.startAction(action.id);
  },

  "bladeburner.stopAction": () => {
    const bladeburner = getBladeburner();
    bladeburner.resetAction();
    return true;
  },

  "bladeburner.setCity": (cityName: unknown) => {
    const bladeburner = getBladeburner();
    const city = requireString(cityName, "city") as CityName;
    if (!Object.values(CityName).includes(city)) throw new Error(`Unknown city: ${city}`);
    bladeburner.city = city;
    return true;
  },

  "bladeburner.setActionLevel": (actionType: unknown, actionName: unknown, delta: unknown) => {
    const bladeburner = getBladeburner();
    const action = getBladeburnerAction(bladeburner, actionType, actionName);
    if (!("level" in action) || !("maxLevel" in action)) {
      throw new Error(`Action ${action.name} does not have a level`);
    }
    const change = requireInteger(delta, "delta");
    const nextLevel = action.level + change;
    if (nextLevel < 1 || nextLevel > action.maxLevel) {
      throw new Error(`Action level must be between 1 and ${action.maxLevel}`);
    }
    action.level = nextLevel;
    if (bladeburner.action && bladeburner.action.name === action.name) {
      bladeburner.startAction(bladeburner.action);
    }
    return action.level;
  },

  "bladeburner.setAutolevel": (actionType: unknown, actionName: unknown, enabled: unknown) => {
    const bladeburner = getBladeburner();
    const action = getBladeburnerAction(bladeburner, actionType, actionName);
    if (!("autoLevel" in action)) throw new Error(`Action ${action.name} does not support autolevel`);
    action.autoLevel = requireBoolean(enabled, "enabled");
    return true;
  },

  "bladeburner.setTeamSize": (actionType: unknown, actionName: unknown, teamSize: unknown) => {
    const bladeburner = getBladeburner();
    const action = getBladeburnerAction(bladeburner, actionType, actionName);
    if (!("teamCount" in action)) throw new Error(`Action ${action.name} does not use a team`);
    const size = requireInteger(teamSize, "teamSize");
    if (size < 0) throw new Error("teamSize must be a non-negative integer");
    action.teamCount = size;
    return true;
  },

  "bladeburner.upgradeSkill": (skillName: unknown, count: unknown = 1) => {
    const bladeburner = getBladeburner();
    const name = requireString(skillName, "skillName") as BladeburnerSkillName;
    if (!Object.hasOwn(BladeburnerSkills, name)) throw new Error(`Unknown Bladeburner skill: ${name}`);
    return bladeburner.upgradeSkill(name, requireInteger(count, "count"));
  },

  "bladeburner.joinFaction": () => {
    const bladeburner = getBladeburner();
    return bladeburner.joinFaction();
  },

  "bladeburner.consoleCommand": (command: unknown) => {
    const bladeburner = getBladeburner();
    const text = requireString(command, "command");
    bladeburner.postToConsole("> " + text);
    bladeburner.executeConsoleCommands(text);
    return true;
  },
};
