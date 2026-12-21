import { EventEmitter } from "../../utils/EventEmitter";
import type { BuiOpenPayload } from "./protocol";

/** Client-side event emitted when a browser UI script should open a window. */
export const BuiOpenEvents = new EventEmitter<[BuiOpenPayload]>();
