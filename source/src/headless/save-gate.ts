/**
 * Process-wide save write gate (engine-side restart barrier).
 *
 * Normal saves (checkpoint, original autosave, manual save, final SIGTERM
 * save) enter through beginSaveOperation(). Once an import/restore/reset
 * switch starts, the gate is closed synchronously so:
 *   - new save operations are rejected with SaveBlockedError,
 *   - the switch waits for already-started save operations to finish,
 *   - the switch itself performs the disk replacement under the db write lock.
 *
 * On success the gate stays closed and restartPending is set, so the old
 * engine can never write over the new save while it exits. On failure the gate
 * is reopened and the engine continues normally.
 *
 * This module has no Node/React dependencies and is safe to import from both
 * the server bundle and the browser bundle (where the gate is never closed).
 */

export class SaveBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SaveBlockedError";
  }
}

let saveGateClosed = false;
let restartPending = false;
let saveGateReason = "";
let activeSaveOperations = 0;
const idleWaiters: Array<() => void> = [];

export function isSaveGateClosed(): boolean {
  return saveGateClosed;
}

export function isRestartPending(): boolean {
  return restartPending;
}

export function getSaveGateReason(): string {
  return saveGateReason;
}

export function saveGateErrorMessage(): string {
  return `Saving is disabled: ${saveGateReason || "engine restart pending"}`;
}

/** Throws when new save operations are blocked. */
export function assertSavesAllowed(): void {
  if (saveGateClosed) throw new SaveBlockedError(saveGateErrorMessage());
}

/**
 * Used by the db write entry points. Saves that were already started before
 * the gate closed are still allowed to finish (activeSaveOperations > 0); all
 * new direct writes are rejected.
 */
export function assertSaveWriteAllowed(): void {
  if (saveGateClosed && activeSaveOperations === 0) throw new SaveBlockedError(saveGateErrorMessage());
}

/**
 * Register a save operation (e.g. SaveObject.saveGame). Throws if the gate is
 * closed. The returned callback must be invoked in a finally block.
 */
export function beginSaveOperation(): () => void {
  assertSavesAllowed();
  activeSaveOperations += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeSaveOperations -= 1;
    if (activeSaveOperations === 0) {
      const waiters = idleWaiters.splice(0);
      for (const resolve of waiters) resolve();
    }
  };
}

export function waitForActiveSaveOperations(): Promise<void> {
  if (activeSaveOperations === 0) return Promise.resolve();
  return new Promise((resolve) => {
    idleWaiters.push(resolve);
  });
}

/** Close the gate for a switch. New saves are rejected immediately. */
export function closeSaveGate(reason: string): void {
  saveGateClosed = true;
  saveGateReason = reason;
}

/** Successfully switched: keep the gate closed and mark restart pending. */
export function markRestartPending(reason: string): void {
  saveGateClosed = true;
  restartPending = true;
  saveGateReason = reason;
}

/** Switch failed or never happened: allow normal operation again. */
export function openSaveGate(): void {
  saveGateClosed = false;
  restartPending = false;
  saveGateReason = "";
}
