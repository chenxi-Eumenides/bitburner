import type { PlayerBaseWork } from "../../Work/Work";

import type { PlayerObject } from "./PlayerObject";
import { IS_CLIENT } from "../../mirror/bypass";
import { callAction } from "../../mirror/actions";
import { getDialogOrigin, getWorkOrigin, setWorkOrigin, withDialogOrigin } from "../../utils/dialogOrigin";

export function startWork(this: PlayerObject, w: PlayerBaseWork): void {
  if (this.currentWork !== null) {
    const previous = this.currentWork;
    withDialogOrigin(getWorkOrigin(previous), () => previous.finish(true));
  }
  this.currentWork = w;
  setWorkOrigin(w, getDialogOrigin());
}
export function processWork(this: PlayerObject, cycles = 1): void {
  if (this.currentWork === null) return;
  const finished = this.currentWork.process(cycles);
  if (finished) {
    this.finishWork(false);
  }
}
export function finishWork(this: PlayerObject, cancelled: boolean, suppressDialog?: boolean): void {
  if (IS_CLIENT) {
    callAction("world.finishWork", [cancelled, Boolean(suppressDialog)]);
    return;
  }
  if (this.currentWork === null) return;
  const work = this.currentWork;
  withDialogOrigin(getWorkOrigin(work), () => work.finish(cancelled, !!suppressDialog));
  this.currentWork = null;
  this.focus = false;
}
