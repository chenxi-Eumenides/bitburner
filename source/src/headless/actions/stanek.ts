/**
 * Phase-2 server-side action registry: Stanek's Gift.
 *
 * Handlers receive plain JSON arguments from the client, resolve the real
 * game objects here and delegate to the original helpers/methods.
 */
import type { ActionHandler } from "./world";

import { Player } from "@player";
import { AugmentationName } from "@enums";

import { normalizeFragmentRotation, staneksGift } from "../../CotMG/Helper";
import { FragmentById } from "../../CotMG/Fragment";

import { requireInteger } from "./helpers";

// ---------------------------------------------------------------------------
// Action registry
// ---------------------------------------------------------------------------

export const actions: Record<string, ActionHandler> = {
  "stanek.placeFragment": (rootXValue: unknown, rootYValue: unknown, rotationValue: unknown, fragmentIdValue: unknown) => {
    if (!Player.hasAugmentation(AugmentationName.StaneksGift1, true)) {
      throw new Error("Stanek's Gift is not installed");
    }
    const rootX = requireInteger(rootXValue, "rootX");
    const rootY = requireInteger(rootYValue, "rootY");
    const rotation = normalizeFragmentRotation(requireInteger(rotationValue, "rotation"));
    const fragmentId = requireInteger(fragmentIdValue, "fragmentId");
    const fragment = FragmentById(fragmentId);
    if (!fragment) throw new Error(`Invalid fragment id: ${fragmentId}`);
    return staneksGift.place(rootX, rootY, rotation, fragment);
  },

  "stanek.removeFragment": (rootXValue: unknown, rootYValue: unknown) => {
    if (!Player.hasAugmentation(AugmentationName.StaneksGift1, true)) {
      throw new Error("Stanek's Gift is not installed");
    }
    const rootX = requireInteger(rootXValue, "rootX");
    const rootY = requireInteger(rootYValue, "rootY");
    return staneksGift.delete(rootX, rootY);
  },

  "stanek.clearGift": () => {
    if (!Player.hasAugmentation(AugmentationName.StaneksGift1, true)) {
      throw new Error("Stanek's Gift is not installed");
    }
    staneksGift.clear();
    return true;
  },
};
