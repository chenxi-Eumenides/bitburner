/**
 * Phase-2 action registry.
 *
 * The `action` command receives `{ name, args }` where `args` are plain JSON
 * values. Handlers are thin wrappers around original game functions/methods;
 * client UI helper modules call `rpcCommand("action", { name, args })` through
 * `mirror/actions.ts`. Each domain file is owned by one migration lane.
 */
import type { ActionHandler } from "./world";
import { actions as worldActions } from "./world";
import { actions as factionActions } from "./faction";
import { actions as tradingActions } from "./trading";
import { actions as scriptActions } from "./script";
import { actions as corpActions } from "./corp";
import { actions as gangActions } from "./gang";
import { actions as bladeburnerActions } from "./bladeburner";
import { actions as sleeveActions } from "./sleeve";
import { actions as goActions } from "./go";
import { actions as stanekActions } from "./stanek";

function mergeActions(...groups: Array<Record<string, ActionHandler>>): Record<string, ActionHandler> {
  const merged: Record<string, ActionHandler> = {};
  for (const group of groups) {
    for (const [name, handler] of Object.entries(group)) {
      if (Object.hasOwn(merged, name)) {
        throw new Error(`Duplicate action handler registered: ${name}`);
      }
      merged[name] = handler;
    }
  }
  return merged;
}

export const actions: Record<string, ActionHandler> = mergeActions(
  worldActions,
  factionActions,
  tradingActions,
  scriptActions,
  corpActions,
  gangActions,
  bladeburnerActions,
  sleeveActions,
  goActions,
  stanekActions,
);

export function listActionNames(): string[] {
  return Object.keys(actions);
}

export type { ActionHandler };
