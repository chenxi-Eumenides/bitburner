/**
 * Snapshot diffing for the incremental sync protocol (PROTOCOL.md section 3).
 *
 * Produces a JSON-Patch subset: { op: "set" | "delete", path: [...], value? }.
 * Paths are relative to the ViewSnapshot root and always include the section
 * key ("modules", "terminal", "tutorial", "activeScripts", "runtime", "meta").
 *
 * Arrays are compared element-wise; appends (old is a strict prefix of new)
 * produce per-index "set" ops, any other array change (shifts, shrinks,
 * reorders) falls back to replacing the whole array for correctness.
 */

export type JsonPathSegment = string | number;

export type Patch =
  | { op: "set"; path: JsonPathSegment[]; value: unknown }
  | { op: "delete"; path: JsonPathSegment[] };

/** Snapshot sections that are diffed. version/protocol/gameVersion/serverTime
 * are volatile metadata handled outside the patch stream. */
const DIFFED_ROOTS = ["modules", "terminal", "tutorial", "activeScripts", "runtime", "meta"] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Structural equality via JSON string (values in snapshots are plain JSON). */
function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function diffValue(oldValue: unknown, newValue: unknown, path: JsonPathSegment[], out: Patch[]): void {
  if (jsonEqual(oldValue, newValue)) return;

  if (Array.isArray(oldValue) && Array.isArray(newValue)) {
    if (newValue.length >= oldValue.length) {
      let samePrefix = true;
      for (let index = 0; index < oldValue.length; index++) {
        if (!jsonEqual(oldValue[index], newValue[index])) {
          samePrefix = false;
          break;
        }
      }
      if (samePrefix) {
        // Pure append: send only the new elements.
        for (let index = oldValue.length; index < newValue.length; index++) {
          out.push({ op: "set", path: [...path, index], value: newValue[index] });
        }
        return;
      }
    }
    // Shift/shrink/reorder: replace the whole array.
    out.push({ op: "set", path: [...path], value: newValue });
    return;
  }

  if (isPlainObject(oldValue) && isPlainObject(newValue)) {
    for (const key of Object.keys(newValue)) {
      if (!Object.hasOwn(oldValue, key)) {
        out.push({ op: "set", path: [...path, key], value: newValue[key] });
      } else {
        diffValue(oldValue[key], newValue[key], [...path, key], out);
      }
    }
    for (const key of Object.keys(oldValue)) {
      if (!Object.hasOwn(newValue, key)) out.push({ op: "delete", path: [...path, key] });
    }
    return;
  }

  out.push({ op: "set", path: [...path], value: newValue });
}

/**
 * Diff two snapshots into a patch list. Volatile top-level metadata
 * (protocol/gameVersion/version/serverTime) is skipped; the diffed sections
 * are DIFFED_ROOTS.
 */
export function diffSnapshot(
  oldSnapshot: Partial<Record<(typeof DIFFED_ROOTS)[number], unknown>> | null | undefined,
  newSnapshot: Record<(typeof DIFFED_ROOTS)[number], unknown>,
): Patch[] {
  const patches: Patch[] = [];
  for (const root of DIFFED_ROOTS) {
    diffValue(oldSnapshot?.[root], newSnapshot[root], [root], patches);
  }
  return patches;
}
