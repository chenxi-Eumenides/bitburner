/**
 * Client-side helper for whitelisted server actions (phase 2).
 *
 * UI helper functions keep their original signatures. Inside them a client
 * branch extracts serializable arguments and calls `callAction(name, args)`,
 * which synchronously asks the server FIFO to execute the corresponding
 * original function and refreshes the local mirror before returning.
 *
 * This module is intentionally a dependency-free leaf: it talks to
 * `mirror/client.ts` through a global hook installed when that module loads.
 * That avoids circular imports (hydrate -> game module -> helper -> client).
 */
import type { CommandResult } from "./types";

type RpcHook = (type: string, payload?: unknown) => CommandResult;

function rpc(type: string, payload: unknown): CommandResult {
  const hook = (globalThis as { __bitburnerRpcCommand?: RpcHook }).__bitburnerRpcCommand;
  if (typeof hook !== "function") {
    return { ok: false, error: "Mirror client is not ready yet (RPC hook missing)" };
  }
  try {
    return hook(type, payload);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function callAction<T = unknown>(name: string, args: unknown[] = []): T {
  const response = rpc("action", { name, args });
  if (!response.ok) {
    throw new Error(response.error ?? `Action failed: ${name}`);
  }
  return response.result as T;
}

/** Like callAction, but returns the full command result instead of throwing. */
export function tryAction(name: string, args: unknown[] = []): CommandResult {
  return rpc("action", { name, args });
}

/** Send a non-action command synchronously (used by migrated UI helpers). */
export function tryCommand(type: string, payload: unknown = {}): CommandResult {
  return rpc(type, payload);
}
