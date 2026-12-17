/**
 * Leaf module shared between the mirror client and game code (Settings.ts).
 * Must not import anything game-related to keep it free of circular imports.
 *
 * While the mirror is hydrating (or re-applying a server update), Settings
 * writes are plain local writes into the raw object instead of `settings.update`
 * commands: the data being written comes from the server already.
 */

export const IS_CLIENT: boolean = process.env.BITBURNER_CLIENT === "true";

let hydrationDepth = 0;

export function beginMirrorHydration(): void {
  hydrationDepth++;
}

export function endMirrorHydration(): void {
  hydrationDepth = Math.max(0, hydrationDepth - 1);
}

/** True while a snapshot hydration / patch application is in progress. */
export function isMirrorLoading(): boolean {
  return hydrationDepth > 0;
}
