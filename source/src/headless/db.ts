/**
 * Server-side replacement for src/db.ts (IndexedDB) used by the headless
 * Node bundle. The client build keeps using the original IndexedDB module;
 * webpack.server.config.js aliases src/db.ts to this file (DESIGN.md
 * sections 4 and 8).
 *
 * Guarantees:
 * - Official SaveData is stored unchanged (gzip bytes or base64 string),
 *   directly importable by the original Bitburner. Loads and snapshots detect
 *   the format from the gzip magic bytes, so legacy text saves work too.
 * - Every save() is durable before it resolves: the new current save is
 *   written to a temp file + fsync in the same directory, snapshots are
 *   prepared from the old current save without moving it, and finally the
 *   current save is replaced with an atomic rename followed by a directory
 *   fsync. A failure at any stage leaves the old current save untouched.
 * - The current save plus the 3 most recent previous saves are kept for
 *   rollback (see readSnapshot for phase 1 / watchdog use).
 * - Import/restore/reset run inside a single exclusive switch: the save gate
 *   is closed, already-started saves finish, the disk switch happens under
 *   the write lock and the gate stays closed when the engine is about to exit.
 * - If the current save is missing at startup, an intentional reset is
 *   distinguished from data loss via a marker file; otherwise the newest
 *   valid snapshot is restored instead of silently starting a new game.
 */

import { access, copyFile, link, mkdir, open, readFile, rename, stat, unlink } from "node:fs/promises";
import * as path from "node:path";
import { randomBytes } from "node:crypto";

import type { SaveData } from "../types";
import { InvalidSaveData, encodeJsonSaveString } from "../utils/SaveDataUtils";
import { isSaveData, validateSaveData } from "../utils/TypeAssertion";
import {
  assertSaveWriteAllowed,
  closeSaveGate,
  markRestartPending,
  openSaveGate,
  waitForActiveSaveOperations,
} from "./save-gate";
import { validateSaveDataComplete } from "./save-validation";

const CURRENT_SAVE_BASENAME = "bitburnerSave";
const CURRENT_SAVE_BINARY = `${CURRENT_SAVE_BASENAME}.json.gz`;
const CURRENT_SAVE_TEXT = `${CURRENT_SAVE_BASENAME}.json`;
const SNAPSHOTS_DIR_NAME = "snapshots";
const RESET_MARKER_NAME = ".reset-intent";
export const SNAPSHOT_COUNT = 3;

/** Parity with the browser db module: RecoveryRoot imports this class to
 * detect corrupted IndexedDB state. The filesystem db never throws it, but
 * the import must resolve for the shared bundle. */
export class IndexedDBVersionError extends Error {}

/**
 * Serialization queue for save/rotate/delete operations. Checkpoint saves,
 * command-triggered saves and import/restore writes must never interleave:
 * rotating snapshots concurrently would corrupt the rollback chain
 * (PROTOCOL.md section 1: all writes go through the engine's single queue).
 */
let writeQueue: Promise<unknown> = Promise.resolve();
function withWriteLock<T>(task: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(task, task);
  writeQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/** Resolve (per call, so tests/tools can reconfigure via env) the data dir. */
function getDataDir(): string {
  return process.env.BITBURNER_DATA_DIR || path.join(process.cwd(), "server-data");
}

function getSnapshotsDir(): string {
  return path.join(getDataDir(), SNAPSHOTS_DIR_NAME);
}

function getResetMarkerPath(): string {
  return path.join(getDataDir(), RESET_MARKER_NAME);
}

export function getCurrentSavePath(): string {
  return path.join(getDataDir(), CURRENT_SAVE_BINARY);
}

export function getSnapshotPath(index: number): string {
  return path.join(getSnapshotsDir(), `${CURRENT_SAVE_BASENAME}.${index}.json.gz`);
}

function possibleCurrentSavePaths(): string[] {
  const dir = getDataDir();
  return [path.join(dir, CURRENT_SAVE_BINARY), path.join(dir, CURRENT_SAVE_TEXT)];
}

function possibleSnapshotPaths(index: number): string[] {
  const dir = getSnapshotsDir();
  return [path.join(dir, `${CURRENT_SAVE_BASENAME}.${index}.json.gz`), path.join(dir, `${CURRENT_SAVE_BASENAME}.${index}.json`)];
}

function exists(filePath: string): Promise<boolean> {
  return access(filePath).then(
    () => true,
    () => false,
  );
}

async function removeFileIfExists(filePath: string): Promise<void> {
  try {
    await unlink(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

function firstExisting(paths: string[]): Promise<string | undefined> {
  return (async () => {
    for (const candidate of paths) {
      if (await exists(candidate)) return candidate;
    }
    return undefined;
  })();
}

async function fsyncDirectory(dirPath: string): Promise<void> {
  let handle;
  try {
    handle = await open(dirPath, "r");
    await handle.sync();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // Some filesystems/platforms do not allow fsync on a directory; ignore
    // only the known "unsupported" errors, keep real I/O failures visible.
    if (code !== "EINVAL" && code !== "EPERM" && code !== "ENOTSUP" && code !== "EISDIR" && code !== "EBADF") {
      throw error;
    }
  } finally {
    if (handle) await handle.close().catch(() => undefined);
  }
}

function tempPathFor(finalPath: string, label: string): string {
  return path.join(
    path.dirname(finalPath),
    `.${label}-${process.pid}-${randomBytes(4).toString("hex")}`,
  );
}

/** Prepare a durable temp file in the destination directory (no rename yet). */
async function prepareTempFile(finalPath: string, data: SaveData): Promise<string> {
  await mkdir(path.dirname(finalPath), { recursive: true });
  const tmpPath = tempPathFor(finalPath, `${path.basename(finalPath)}.tmp`);
  let handle;
  try {
    handle = await open(tmpPath, "w");
    if (typeof data === "string") {
      await handle.writeFile(data, "utf8");
    } else {
      await handle.writeFile(data);
    }
    await handle.sync();
    await handle.close();
    handle = undefined;
    return tmpPath;
  } catch (error) {
    if (handle) await handle.close().catch(() => undefined);
    await removeFileIfExists(tmpPath).catch(() => undefined);
    throw error;
  }
}

/** Atomic durable write: tmp file in same dir + fsync + rename + dir fsync. */
async function atomicWrite(finalPath: string, data: SaveData): Promise<void> {
  const tmpPath = await prepareTempFile(finalPath, data);
  try {
    await rename(tmpPath, finalPath);
    await fsyncDirectory(path.dirname(finalPath));
  } catch (error) {
    await removeFileIfExists(tmpPath).catch(() => undefined);
    throw error;
  }
}

async function atomicWriteText(finalPath: string, data: string): Promise<void> {
  await atomicWrite(finalPath, data);
}

/** Read a save file and normalize it to official SaveData: gzip magic ->
 * Uint8Array, otherwise UTF-8 text (base64 save string), with raw JSON text
 * encoded to gzip SaveData. */
async function readSaveFile(filePath: string): Promise<SaveData> {
  const raw = await readFile(filePath);
  if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    // Copy into a plain Uint8Array (Buffer is a Uint8Array over a shared buffer;
    // the official SaveData type requires a standalone ArrayBuffer).
    return new Uint8Array(raw);
  }
  const text = raw.toString("utf8").trim();
  if (text.startsWith(`{"ctor"`)) {
    return await encodeJsonSaveString(text);
  }
  return text;
}

/**
 * Prepare snapshot slot 1 from the old current save without touching the
 * current file (hard link when possible, durable copy as fallback).
 */
async function prepareSnapshotFromCurrent(currentPath: string): Promise<string> {
  const snapshotsDir = getSnapshotsDir();
  await mkdir(snapshotsDir, { recursive: true });
  const tmpSnapshot = tempPathFor(getSnapshotPath(1), "snapshot.tmp");
  try {
    try {
      await link(currentPath, tmpSnapshot);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EXDEV" || code === "EPERM" || code === "EACCES" || code === "ENOTSUP" || code === "ENOSYS") {
        await copyFile(currentPath, tmpSnapshot);
        const handle = await open(tmpSnapshot, "r+");
        try {
          await handle.sync();
        } finally {
          await handle.close();
        }
      } else {
        throw error;
      }
    }
    return tmpSnapshot;
  } catch (error) {
    await removeFileIfExists(tmpSnapshot).catch(() => undefined);
    throw error;
  }
}

async function clearSnapshotSlot(index: number, keepPath?: string): Promise<void> {
  for (const candidate of possibleSnapshotPaths(index)) {
    if (keepPath !== undefined && candidate === keepPath) continue;
    await removeFileIfExists(candidate);
  }
}

/**
 * Shift existing snapshots down by one (2 -> 3, 1 -> 2), leaving slot 1 free
 * for the caller. Snapshot files use canonical `.json.gz` names; stale
 * alternate `.json` names for the same slot are removed so the slot count
 * stays bounded.
 */
async function shiftSnapshotChain(): Promise<void> {
  const snapshotsDir = getSnapshotsDir();
  await mkdir(snapshotsDir, { recursive: true });
  for (let index = SNAPSHOT_COUNT - 1; index >= 1; index--) {
    const source = await firstExisting(possibleSnapshotPaths(index));
    if (source === undefined) continue;
    const destination = getSnapshotPath(index + 1);
    await rename(source, destination);
    await clearSnapshotSlot(index);
    await clearSnapshotSlot(index + 1, destination);
  }
  await fsyncDirectory(snapshotsDir);
}

async function clearResetMarker(): Promise<void> {
  await removeFileIfExists(getResetMarkerPath());
}

async function removeAlternateCurrentPaths(keepPath: string): Promise<void> {
  for (const candidate of possibleCurrentSavePaths()) {
    if (candidate === keepPath) continue;
    await removeFileIfExists(candidate);
  }
}

/**
 * Core save routine (must run inside withWriteLock):
 * 1. validate data
 * 2. write the new current save to a temp file + fsync (current untouched)
 * 3. prepare snapshot 1 as a durable copy/link of the old current save
 * 4. shift old snapshots, install snapshot 1
 * 5. atomically rename the new temp file over the current save
 * 6. sync the directory and remove stale format alternatives / reset marker
 *
 * Any failure before step 5 leaves the previous current save intact.
 */
async function saveInternal(saveData: SaveData): Promise<void> {
  const validationResult = validateSaveData(saveData);
  if (!validationResult.success) {
    throw new InvalidSaveData(validationResult.message);
  }
  const dataDir = getDataDir();
  const snapshotsDir = getSnapshotsDir();
  await mkdir(dataDir, { recursive: true });
  const target =
    typeof saveData === "string" ? path.join(dataDir, CURRENT_SAVE_TEXT) : getCurrentSavePath();
  const current = await firstExisting(possibleCurrentSavePaths());

  // Prepare both temp files before mutating anything.
  let tmpNew: string | undefined = await prepareTempFile(target, saveData);
  let tmpSnapshot: string | undefined;
  try {
    if (current !== undefined) {
      tmpSnapshot = await prepareSnapshotFromCurrent(current);
    }
    if (tmpSnapshot !== undefined) {
      await shiftSnapshotChain();
      await mkdir(snapshotsDir, { recursive: true });
      await rename(tmpSnapshot, getSnapshotPath(1));
      tmpSnapshot = undefined;
      await clearSnapshotSlot(1, getSnapshotPath(1));
      await fsyncDirectory(snapshotsDir);
    }
    await rename(tmpNew, target);
    tmpNew = undefined;
    await fsyncDirectory(dataDir);
    await removeAlternateCurrentPaths(target);
    await clearResetMarker();
    await fsyncDirectory(dataDir);
  } catch (error) {
    if (tmpNew !== undefined) await removeFileIfExists(tmpNew).catch(() => undefined);
    if (tmpSnapshot !== undefined) await removeFileIfExists(tmpSnapshot).catch(() => undefined);
    throw error;
  }
}

/**
 * Run a save switch (import/restore/reset) atomically with respect to saves:
 * close the save gate, wait for already-started saves, run the switch under
 * the db write lock, then keep the gate closed + mark restart pending.
 * Any failure reopens the gate so the engine keeps running normally.
 */
async function runRestartSwitch<T>(label: string, task: () => Promise<T>): Promise<T> {
  closeSaveGate(`${label} restart pending`);
  try {
    await waitForActiveSaveOperations();
    const result = await task();
    markRestartPending(`${label} restart pending`);
    return result;
  } catch (error) {
    openSaveGate();
    throw error;
  }
}

/** Save as the new current save with rotation, then schedule restart. */
export async function saveForRestart(saveData: SaveData): Promise<void> {
  return runRestartSwitch("save switch", () => withWriteLock(() => saveInternal(saveData)));
}

/** Move the current save into snapshot slot 1 (shifting the older snapshots),
 * without moving or deleting the current file. Kept for compatibility; the
 * copy is durable and the current save is never lost on failure. */
export async function rotateCurrentToSnapshot(): Promise<void> {
  assertSaveWriteAllowed();
  return withWriteLock(async () => {
    const current = await firstExisting(possibleCurrentSavePaths());
    if (current === undefined) return;
    let tmpSnapshot: string | undefined = await prepareSnapshotFromCurrent(current);
    try {
      await shiftSnapshotChain();
      await mkdir(getSnapshotsDir(), { recursive: true });
      await rename(tmpSnapshot, getSnapshotPath(1));
      tmpSnapshot = undefined;
      await clearSnapshotSlot(1, getSnapshotPath(1));
      await fsyncDirectory(getSnapshotsDir());
    } catch (error) {
      if (tmpSnapshot !== undefined) await removeFileIfExists(tmpSnapshot).catch(() => undefined);
      throw error;
    }
  });
}

/**
 * Atomically write SaveData as the current save WITHOUT rotating snapshots.
 * Used by import/restore which have already rotated explicitly.
 */
export async function writeCurrentNoRotate(saveData: SaveData): Promise<void> {
  assertSaveWriteAllowed();
  return withWriteLock(async () => {
    const validationResult = validateSaveData(saveData);
    if (!validationResult.success) {
      throw new InvalidSaveData(validationResult.message);
    }
    const target =
      typeof saveData === "string" ? path.join(getDataDir(), CURRENT_SAVE_TEXT) : getCurrentSavePath();
    await atomicWrite(target, saveData);
    await removeAlternateCurrentPaths(target);
    await clearResetMarker();
    await fsyncDirectory(getDataDir());
  });
}

/** Delete the current save file only, keeping every rollback snapshot
 * (used by game.reset: the old save stays reachable via snapshots). */
export async function deleteCurrentOnly(): Promise<void> {
  assertSaveWriteAllowed();
  return withWriteLock(async () => {
    for (const candidate of possibleCurrentSavePaths()) {
      await removeFileIfExists(candidate);
    }
    await fsyncDirectory(getDataDir());
  });
}

/**
 * Reset to a new game: store the latest save data as snapshot 1 (shifting the
 * old rollback chain), write the reset marker, then remove the current save.
 * Every step is failure-safe: the current save is only removed after snapshot
 * 1 and the marker are durable, and any failure leaves the current save in
 * place.
 */
export async function resetForRestart(saveData: SaveData): Promise<void> {
  return runRestartSwitch("game.reset", () =>
    withWriteLock(async () => {
      const validationResult = validateSaveData(saveData);
      if (!validationResult.success) {
        throw new InvalidSaveData(validationResult.message);
      }
      const dataDir = getDataDir();
      const snapshotsDir = getSnapshotsDir();
      await mkdir(snapshotsDir, { recursive: true });
      await mkdir(dataDir, { recursive: true });
      let tmpSnapshot: string | undefined = await prepareTempFile(getSnapshotPath(1), saveData);
      try {
        await shiftSnapshotChain();
        await rename(tmpSnapshot, getSnapshotPath(1));
        tmpSnapshot = undefined;
        await clearSnapshotSlot(1, getSnapshotPath(1));
        await fsyncDirectory(snapshotsDir);
        // Marker written before removing current: if we crash after removing
        // current, startup knows this was an intentional reset (new game).
        await atomicWriteText(getResetMarkerPath(), `${new Date().toISOString()}\n`);
        for (const candidate of possibleCurrentSavePaths()) {
          await removeFileIfExists(candidate);
        }
        await fsyncDirectory(dataDir);
      } catch (error) {
        if (tmpSnapshot !== undefined) await removeFileIfExists(tmpSnapshot).catch(() => undefined);
        throw error;
      }
    }),
  );
}

export interface SnapshotInfo {
  index: number;
  exists: boolean;
  savedAt?: number;
  size?: number;
}

/** List the rollback snapshot slots (1 = most recent) with metadata. */
export async function listSnapshots(): Promise<SnapshotInfo[]> {
  const result: SnapshotInfo[] = [];
  for (let index = 1; index <= SNAPSHOT_COUNT; index++) {
    const found = await firstExisting(possibleSnapshotPaths(index));
    if (found === undefined) {
      result.push({ index, exists: false });
      continue;
    }
    try {
      const stats = await stat(found);
      result.push({ index, exists: true, savedAt: Math.round(stats.mtimeMs), size: stats.size });
    } catch {
      result.push({ index, exists: true });
    }
  }
  return result;
}

/**
 * Persist official SaveData. Mirrors the validation contract of the original
 * src/db.ts save(): invalid data throws InvalidSaveData and nothing is written.
 */
export async function save(saveData: SaveData): Promise<void> {
  assertSaveWriteAllowed();
  return withWriteLock(() => saveInternal(saveData));
}

async function findLatestValidSnapshot(): Promise<{ index: number; data: SaveData } | undefined> {
  for (let index = 1; index <= SNAPSHOT_COUNT; index++) {
    const snapshotPath = await firstExisting(possibleSnapshotPaths(index));
    if (snapshotPath === undefined) continue;
    try {
      const data = await readSaveFile(snapshotPath);
      await validateSaveDataComplete(data);
      return { index, data };
    } catch (error) {
      console.warn(
        `[db] snapshot #${index} is invalid and was skipped: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return undefined;
}

async function anySnapshotExists(): Promise<boolean> {
  for (let index = 1; index <= SNAPSHOT_COUNT; index++) {
    if ((await firstExisting(possibleSnapshotPaths(index))) !== undefined) return true;
  }
  return false;
}

/**
 * Load the current save. Returns undefined when no save exists (the engine
 * then starts a new game, matching the original LoadingScreen behavior).
 *
 * If the current file is missing but snapshots exist:
 * - a reset marker means the last reset was intentional -> new game;
 * - otherwise the newest valid snapshot is restored as current instead of
 *   silently starting a new game and overwriting the rollback data.
 */
export async function load(skipCheckingLoadedData = false): Promise<SaveData | undefined> {
  return withWriteLock(async () => {
    const current = await firstExisting(possibleCurrentSavePaths());
    if (current !== undefined) {
      const result = await readSaveFile(current);
      if (skipCheckingLoadedData || isSaveData(result)) {
        if (await exists(getResetMarkerPath())) {
          // A reset was interrupted before removing the current save; the
          // current save is still authoritative, so drop the stale marker.
          await clearResetMarker().catch(() => undefined);
        }
        return result;
      }
      console.error("Invalid save data on disk:", current);
      throw new Error("Save data exists, but its type is invalid.");
    }

    if (await exists(getResetMarkerPath())) {
      console.warn("[db] current save absent after an intentional reset; starting a new game");
      return undefined;
    }

    if (!(await anySnapshotExists())) {
      return undefined;
    }

    const recovered = await findLatestValidSnapshot();
    if (recovered === undefined) {
      throw new Error(
        "Current save is missing and all rollback snapshots are invalid or corrupted. Refusing to start a new game.",
      );
    }
    const data = recovered.data;
    const target =
      typeof data === "string" ? path.join(getDataDir(), CURRENT_SAVE_TEXT) : getCurrentSavePath();
    await mkdir(getDataDir(), { recursive: true });
    const tmp = await prepareTempFile(target, data);
    try {
      await rename(tmp, target);
      await fsyncDirectory(getDataDir());
      await removeAlternateCurrentPaths(target);
      await fsyncDirectory(getDataDir());
    } catch (error) {
      await removeFileIfExists(tmp).catch(() => undefined);
      throw error;
    }
    console.warn(`[db] current save was missing; restored valid snapshot #${recovered.index}`);
    return data;
  });
}

/** Delete the current save and all snapshots (used by kill/reset flows). */
export async function deleteGame(): Promise<void> {
  assertSaveWriteAllowed();
  return withWriteLock(async () => {
    const candidates = [...possibleCurrentSavePaths(), getResetMarkerPath()];
    for (let index = 1; index <= SNAPSHOT_COUNT; index++) {
      candidates.push(...possibleSnapshotPaths(index));
    }
    for (const candidate of candidates) {
      await removeFileIfExists(candidate);
    }
    await fsyncDirectory(getDataDir());
  });
}

/**
 * Copy an external save file (e.g. data/legacy-import/*.json.gz) into the
 * server save slot. The source file is never modified. Goes through save()
 * so snapshots rotate and the write is atomic.
 */
export async function importSaveFromFile(sourcePath: string): Promise<void> {
  const saveData = await readSaveFile(sourcePath);
  await save(saveData);
}

/** Read one of the rollback snapshots (1 = most recent). Phase 1/watchdog hook. */
export async function readSnapshot(index: number): Promise<SaveData | undefined> {
  if (index < 1 || index > SNAPSHOT_COUNT) throw new Error(`Snapshot index must be 1..${SNAPSHOT_COUNT}`);
  const snapshot = await firstExisting(possibleSnapshotPaths(index));
  if (snapshot === undefined) return undefined;
  return await readSaveFile(snapshot);
}

/** Restore a snapshot into the current slot without loading it into the engine. */
export async function restoreSnapshot(index: number): Promise<void> {
  const snapshot = await readSnapshot(index);
  if (snapshot === undefined) throw new Error(`No snapshot #${index} available.`);
  await validateSaveDataComplete(snapshot);
  await saveForRestart(snapshot);
}
