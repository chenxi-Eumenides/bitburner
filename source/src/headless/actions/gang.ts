/**
 * Phase-2 server-side action registry: Gang.
 *
 * Handlers receive plain JSON arguments from the client, resolve the real
 * game objects here and delegate to the original helpers/methods.
 */
import type { ActionHandler } from "./world";
import type { GangMemberUpgradeName, GangTaskName } from "@nsdefs";

import { Player } from "@player";

import { GangMemberUpgrades } from "../../Gang/GangMemberUpgrades";
import type { GangMember } from "../../Gang/GangMember";

import { requireBoolean, requireString } from "./helpers";

// ---------------------------------------------------------------------------
// Gang helpers
// ---------------------------------------------------------------------------

function getGang() {
  const gang = Player.gang;
  if (!gang) throw new Error("Player does not have a gang");
  return gang;
}

function getGangMember(gang: ReturnType<typeof getGang>, memberName: unknown): GangMember {
  const name = requireString(memberName, "memberName");
  const member = gang.members.find((m) => m.name === name);
  if (!member) throw new Error(`Unknown gang member: ${name}`);
  return member;
}

// ---------------------------------------------------------------------------
// Action registry
// ---------------------------------------------------------------------------

export const actions: Record<string, ActionHandler> = {
  "gang.recruitMember": (name: unknown) => {
    const gang = getGang();
    return gang.recruitMember(requireString(name, "name"));
  },

  "gang.ascendMember": (memberName: unknown) => {
    const gang = getGang();
    const member = getGangMember(gang, memberName);
    return gang.ascendMember(member);
  },

  "gang.assignTask": (memberName: unknown, taskName: unknown) => {
    const gang = getGang();
    const member = getGangMember(gang, memberName);
    return member.assignToTask(requireString(taskName, "taskName") as GangTaskName);
  },

  "gang.buyUpgrade": (memberName: unknown, upgradeName: unknown) => {
    const gang = getGang();
    const member = getGangMember(gang, memberName);
    const name = requireString(upgradeName, "upgradeName") as GangMemberUpgradeName;
    if (!Object.hasOwn(GangMemberUpgrades, name)) throw new Error(`Unknown gang upgrade: ${name}`);
    return member.buyUpgrade(GangMemberUpgrades[name]);
  },

  "gang.setTerritoryWarfareEngaged": (enabled: unknown) => {
    const gang = getGang();
    gang.territoryWarfareEngaged = requireBoolean(enabled, "enabled");
    return true;
  },

  "gang.setNotifyMemberDeath": (enabled: unknown) => {
    const gang = getGang();
    gang.notifyMemberDeath = requireBoolean(enabled, "enabled");
    return true;
  },
};
