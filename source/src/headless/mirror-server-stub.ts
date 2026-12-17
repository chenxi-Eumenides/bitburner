/**
 * Server-bundle replacement for src/mirror/client.ts (PROTOCOL.md section 7
 * is client-only). webpack.server.config.js aliases the mirror client to this
 * stub: the engine process IS the authority, so the client hydration module
 * graph (mirror/client -> mirror/hydrate -> half the UI tree) must stay out
 * of the server bundle — statically importing it from game files like
 * SaveObject.ts changed the module init order and broke the Settings/Theme
 * import cycle ("Cannot access 'Settings' before initialization").
 *
 * IS_CLIENT is false here (BITBURNER_CLIENT is not set), so game code never
 * calls these; they only need to exist for the imports to resolve.
 */

function unavailable(what: string): never {
  throw new Error(`${what} is not available in the server engine bundle (client-only mirror API).`);
}

export type MirrorStatus = "connecting" | "connected" | "reconnecting" | "error";

export interface MirrorStatusInfo {
  status: MirrorStatus;
  session: string | null;
  version: number;
  connected: boolean;
  hasSnapshot: boolean;
}

export async function ensureMirrorConnection(): Promise<void> {
  unavailable("ensureMirrorConnection");
}

export function applySnapshot(_next: unknown, _nextSession?: string): void {
  unavailable("applySnapshot");
}

export async function sendCommand(_type: string, _payload?: unknown, _options?: { sync?: boolean }): Promise<{
  ok: boolean;
  error?: string;
}> {
  unavailable("sendCommand");
}

export function rpcCommand(_type: string, _payload?: unknown): { ok: boolean; error?: string } {
  unavailable("rpcCommand");
}

export function getMirrorStatus(): MirrorStatusInfo {
  return { status: "error", session: null, version: 0, connected: false, hasSnapshot: false };
}

export function subscribeConnection(_listener: (status: MirrorStatus) => void): () => void {
  return () => undefined;
}

export function onEvent(_listener: (event: unknown) => void): () => void {
  return () => undefined;
}

export function resync(): void {
  unavailable("resync");
}
