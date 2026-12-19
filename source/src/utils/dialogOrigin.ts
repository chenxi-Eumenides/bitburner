/**
 * Dialog origin tracking (pure module: no Node/DOM dependencies).
 *
 * Modal dialogs (AlertEvents -> alert/dialog protocol events) are routed to
 * the browser page that triggered them. The active origin is set while a
 * command executes and, for long-running work, stored on the work instance so
 * an asynchronous completion dialog still carries the initiating page id.
 */

let currentDialogOrigin: string | undefined = undefined;

export function getDialogOrigin(): string | undefined {
  return currentDialogOrigin;
}

export function setDialogOrigin(origin: string | undefined): void {
  currentDialogOrigin = origin;
}

/** Run `fn` with `origin` as the active dialog origin, restoring the previous value afterwards. */
export function withDialogOrigin<T>(origin: string | undefined, fn: () => T): T {
  const previous = currentDialogOrigin;
  currentDialogOrigin = origin;
  try {
    return fn();
  } finally {
    currentDialogOrigin = previous;
  }
}

const workOrigins = new WeakMap<object, string>();

export function setWorkOrigin(work: object, origin: string | undefined): void {
  if (origin === undefined) {
    workOrigins.delete(work);
  } else {
    workOrigins.set(work, origin);
  }
}

export function getWorkOrigin(work: object): string | undefined {
  return workOrigins.get(work);
}
