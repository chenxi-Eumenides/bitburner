/**
 * Per-browser-page identity used to route modal (alert/dialog) events back to
 * the page that triggered them.
 *
 * Pure module: no DOM/Node dependency beyond the standard `crypto` global when
 * available (falling back to Math.random). The id is generated lazily and
 * reused for the whole lifetime of the page (including WS reconnects).
 */

const PAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const RANDOM_LENGTH = 20;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

let cachedPageId: string | null = null;

export function isValidPageId(value: unknown): value is string {
  return typeof value === "string" && PAGE_ID_PATTERN.test(value);
}

function randomToken(length: number): string {
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;
  const bytes = new Uint8Array(length);
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let index = 0; index < length; index++) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  let token = "";
  for (let index = 0; index < length; index++) {
    token += ALPHABET[bytes[index] % ALPHABET.length];
  }
  return token;
}

/** Stable random id for the current browser page, matching the gateway's pageId format. */
export function getPageId(): string {
  if (cachedPageId === null) {
    cachedPageId = `page-${randomToken(RANDOM_LENGTH)}`;
  }
  return cachedPageId;
}
