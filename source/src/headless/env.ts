/**
 * Environment detection shared by headless (Node) and client (browser) code.
 * This module must stay free of Node built-ins and DOM access so that the
 * normal client bundle can import it without side effects.
 */

/** True when the game engine runs inside the Node headless server bundle. */
export const IS_HEADLESS: boolean = typeof process !== "undefined" && process.versions?.node != null;
