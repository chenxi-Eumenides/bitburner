/**
 * Shared argument validation helpers for headless action handlers.
 */
export function requireString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
}

export function requireNumber(value: unknown, label: string): number {
  const num = Number(value);
  if (!Number.isFinite(num)) throw new Error(`${label} must be a finite number`);
  return num;
}

export function requireInteger(value: unknown, label: string): number {
  const num = Number(value);
  if (!Number.isInteger(num)) throw new Error(`${label} must be an integer`);
  return num;
}

export function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label} must be a boolean`);
  return value;
}
