/**
 * Minimal browser globals for running the original game engine in Node
 * without a DOM (DESIGN.md section 4, phase 0). This module must be imported
 * BEFORE any game module so that import-time browser access keeps working.
 *
 * Only defines globals that are missing; Node built-ins (performance,
 * navigator, Blob, CompressionStream, btoa, ...) are left untouched.
 *
 * The shims are intentionally inert: nothing renders, everything either
 * no-ops or forwards to console. Game logic never depends on real DOM state.
 */

/* eslint-disable @typescript-eslint/no-var-requires, no-var */

function defineGlobal(name: string, value: unknown): void {
  if ((globalThis as Record<string, unknown>)[name] === undefined) {
    Object.defineProperty(globalThis, name, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
}

/** In-memory localStorage/sessionStorage replacement. */
class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) as string) : null;
  }

  key(index: number): string | null {
    return [...this.store.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(String(key), String(value));
  }
}

interface ShimElement {
  tagName: string;
  style: Record<string, string>;
  children: ShimElement[];
  textContent: string;
  appendChild(child: ShimElement): ShimElement;
  removeChild(child: ShimElement): ShimElement;
  remove(): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  addEventListener(): void;
  removeEventListener(): void;
  click(): void;
  focus(): void;
  removeAttribute(): void;
}

function makeShimElement(tagName = "div"): ShimElement {
  const element: ShimElement = {
    tagName,
    style: {},
    children: [],
    textContent: "",
    appendChild(child: ShimElement) {
      element.children.push(child);
      return child;
    },
    removeChild(child: ShimElement) {
      const index = element.children.indexOf(child);
      if (index >= 0) element.children.splice(index, 1);
      return child;
    },
    remove() {},
    setAttribute(name: string, value: string) {
      (element as unknown as Record<string, string>)[name] = value;
    },
    getAttribute(name: string) {
      return (element as unknown as Record<string, string>)[name] ?? null;
    },
    addEventListener() {},
    removeEventListener() {},
    click() {},
    focus() {},
    removeAttribute() {},
  };
  return element;
}

function installShims(): void {
  const globals = globalThis as unknown as Record<string, unknown>;

  // window === globalThis: all window.* access falls through to Node timers,
  // performance, Blob, btoa, our own shims below, etc.
  defineGlobal("window", globalThis);
  defineGlobal("self", globalThis);
  defineGlobal("global", globalThis);

  defineGlobal("document", {
    title: "",
    body: makeShimElement("body"),
    head: makeShimElement("head"),
    documentElement: makeShimElement("html"),
    hidden: true,
    visibilityState: "hidden",
    adoptedStyleSheets: [],
    createElement: (tagName: string) => makeShimElement(tagName),
    createTextNode: (text: string) => makeShimElement("#text"),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  });

  // Constructed at import time by src/Themes/ui/Theme.tsx.
  class ShimCSSStyleSheet {
    cssRules: unknown[] = [];
    insertRule(rule: string) {
      this.cssRules.push(rule);
      return this.cssRules.length - 1;
    }
    deleteRule() {}
    replaceSync(css: string) {
      this.cssRules = [css];
    }
    replace(css: string) {
      this.replaceSync(css);
      return Promise.resolve(this);
    }
  }
  defineGlobal("CSSStyleSheet", ShimCSSStyleSheet);

  // Loaded before this shim? keep it. Otherwise: no-op location. The headless
  // entry may rewrite href to enable the original "?noscript" behavior.
  if (globals.location === undefined) {
    globals.location = {
      href: "http://localhost/",
      protocol: "http:",
      host: "localhost",
      hostname: "localhost",
      origin: "http://localhost",
      pathname: "/",
      search: "",
      hash: "",
      assign() {},
      replace() {},
      reload() {
        console.warn("[headless] location.reload() is not available; save and restart the server process instead.");
      },
    };
  }

  // Override Node's built-in localStorage (which warns without
  // --localstorage-file and persists elsewhere) with an explicit memory shim.
  for (const storageName of ["localStorage", "sessionStorage"]) {
    Object.defineProperty(globalThis, storageName, {
      value: new MemoryStorage(),
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  // Window-level event listeners. forward "unhandledrejection" to Node's
  // process event (parity with setupUncaughtPromiseHandler in the browser).
  const globalListeners = new Map<string, Set<(event: unknown) => void>>();
  const processEventsBound = new Set<string>();
  const globalAddEventListener = (type: string, listener: (event: unknown) => void): void => {
    let listeners = globalListeners.get(type);
    if (!listeners) {
      listeners = new Set();
      globalListeners.set(type, listeners);
    }
    listeners.add(listener);
    if (type === "unhandledrejection" && !processEventsBound.has(type)) {
      processEventsBound.add(type);
      process.on("unhandledrejection", (reason) => {
        for (const handler of [...(globalListeners.get(type) ?? [])]) {
          handler({ type, reason, preventDefault() {} });
        }
      });
    }
  };
  defineGlobal("addEventListener", globalAddEventListener);
  defineGlobal("removeEventListener", (type: string, listener: (event: unknown) => void) => {
    globalListeners.get(type)?.delete(listener);
  });
  defineGlobal("dispatchEvent", () => true);

  // Dialog APIs: no UI, print instead. Scripts must use ns.prompt/ns.alert
  // (routed through the dialog events), these are only safety nets.
  defineGlobal("alert", (message?: unknown) => console.log(`[alert] ${String(message)}`));
  defineGlobal("confirm", (message?: unknown) => {
    console.log(`[confirm] ${String(message)} -> false`);
    return false;
  });
  defineGlobal("prompt", (message?: unknown) => {
    console.log(`[prompt] ${String(message)} -> null`);
    return null;
  });

  // Animation frame APIs used by UI-ish code paths.
  defineGlobal("requestAnimationFrame", (callback: (time: number) => void) =>
    setTimeout(() => callback(performance.now()), 16),
  );
  defineGlobal("cancelAnimationFrame", (handle: number) => clearTimeout(handle));

  defineGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));

  defineGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  }));

  // Marker used by tools/tests to assert the shim was installed.
  (globalThis as Record<string, unknown>).__BITBURNER_HEADLESS__ = true;
}

installShims();
