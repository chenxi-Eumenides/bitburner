/**
 * EngineManager: forks source/src/gateway/engine-host.mjs (PROTOCOL.md sections 1/3),
 * owns the request id → Promise map, tracks session/version/ready state,
 * streams engine logs, and restarts the engine with backoff when it dies.
 *
 * The gateway never touches game state directly; all reads/writes go through
 * request(method, params) over Node IPC.
 */
import { EventEmitter } from "node:events";
import { fork } from "node:child_process";
import { copyFileSync, createWriteStream, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  CommandError,
  EngineUnavailableError,
  LinePipe,
} from "./util.mjs";

const RESTART_BASE_MS = 500;
const RESTART_MAX_MS = 8000;
/** Uptime after which the backoff counter resets. */
const STABLE_UPTIME_MS = 10_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 120_000;
/** Sync cache cap per pending WS client is handled in sync-hub; here only the log. */
const INTERESTING_LINE = /error|warn|fail|offline|ready|started|import|restor|saved|listening|exit/i;

export class EngineManager extends EventEmitter {
  constructor({ engineHostPath, dataDir, logFile, log }) {
    super();
    this.engineHostPath = engineHostPath;
    this.dataDir = dataDir;
    this.logFile = logFile;
    this.log = log ?? { info() {}, warn() {}, error() {} };

    this.child = null;
    this.reqSeq = 0;
    /** @type {Map<string, {resolve, reject, timer, method}>} */
    this.pending = new Map();

    this.session = null;
    this.version = null;
    /** Last full snapshot cache (updated by ready / sync-with-snapshot / getSnapshot). */
    this.snapshot = null;
    this.gameVersion = null;
    this.engineAlive = false;
    this.readyOnce = false;

    this.stopping = false;
    this._restartAttempts = 0;
    this._restartTimer = null;
    this._startedAt = 0;
    this._childGone = false;
    /** @type {Promise|null} resolved when the current child reports ready */
    this._readyGate = null;
    this._readyGateResolve = null;
    /** shared in-flight getSnapshot promise (dedupes WS clients connecting pre-cache) */
    this._snapshotPromise = null;
    this._logStream = null;
  }

  // ---------------------------------------------------------------- start/stop

  start() {
    if (this.child) return;
    if (this.stopping) return;
    this._childGone = false;
    mkdirSync(this.dataDir, { recursive: true });

    if (!existsSync(this.engineHostPath)) {
      this.log.warn(`engine host not found at ${this.engineHostPath}; retrying in 2s`);
      this._scheduleRestart(2000);
      return;
    }

    let child;
    try {
      child = fork(this.engineHostPath, [], {
        env: { ...process.env, BITBURNER_DATA_DIR: this.dataDir },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
        windowsHide: true,
      });
    } catch (err) {
      this.log.error(`fork engine failed: ${err.message}; retrying in 2s`);
      this._scheduleRestart(2000);
      return;
    }

    this.child = child;
    this._startedAt = Date.now();
    this.engineAlive = true; // process spawned; "ready" confirms the game itself
    this._readyGate = new Promise((resolve) => {
      this._readyGateResolve = resolve;
    });

    if (!this._logStream || this._logStream.destroyed) {
      this._logStream = createWriteStream(this.logFile, { flags: "a" });
    }
    this._logStream.write(
      `\n=== engine start ${new Date().toISOString()} pid=${child.pid} dataDir=${this.dataDir} ===\n`,
    );

    const outPipe = new LinePipe((line) => {
      this._logStream.write(line + "\n");
      if (INTERESTING_LINE.test(line)) this.log.info(`[engine] ${line}`);
    });
    const errPipe = new LinePipe((line) => {
      this._logStream.write("[stderr] " + line + "\n");
      this.log.warn(`[engine:err] ${line}`);
    });
    child.stdout.on("data", (chunk) => outPipe.write(chunk));
    child.stderr.on("data", (chunk) => errPipe.write(chunk));
    child.stdout.on("end", () => outPipe.flush());
    child.stderr.on("end", () => errPipe.flush());

    child.on("message", (msg) => {
      try {
        this._onMessage(msg);
      } catch (err) {
        this.log.error(`engine message handler error: ${err?.stack || err}`);
      }
    });

    child.on("exit", (code, signal) => this._onExit(code, signal));
    child.on("error", (err) => {
      // spawn failures etc.; exit may or may not fire afterwards
      this.log.error(`engine process error: ${err.message}`);
      if (!this._childGone) {
        this._childGone = true;
        this._handleGone(null, "spawn-error");
      }
    });
    child.on("disconnect", () => {
      // IPC channel closed; make sure the process does not linger.
      setTimeout(() => {
        if (this.child === child && !child.killed && child.exitCode === null) {
          this.log.warn("engine still alive after IPC disconnect; sending SIGTERM");
          try {
            child.kill("SIGTERM");
          } catch {
            /* already gone */
          }
        }
      }, 2000).unref();
    });

    this.log.info(`engine forked pid=${child.pid} (host=${this.engineHostPath})`);
    this.emit("starting");
  }

  async stop({ timeoutMs = 5000 } = {}) {
    this.stopping = true;
    clearTimeout(this._restartTimer);
    this._restartTimer = null;
    const child = this.child;
    if (!child) return;
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve();
        }
      };
      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          /* already gone */
        }
        setTimeout(finish, 500).unref?.();
        setTimeout(finish, 500);
      }, timeoutMs);
      child.once("exit", finish);
      try {
        child.kill("SIGTERM");
      } catch {
        finish();
      }
    });
    this.child = null;
    this.engineAlive = false;
    try {
      this._logStream?.end();
    } catch {
      /* ignore */
    }
  }

  _scheduleRestart(delayMs) {
    if (this.stopping) return;
    clearTimeout(this._restartTimer);
    this._restartTimer = setTimeout(() => {
      this._restartTimer = null;
      if (this.stopping) return;
      this.start();
    }, delayMs);
    this._restartTimer.unref?.();
    this.log.info(`engine restart scheduled in ${delayMs}ms`);
  }

  _onExit(code, signal) {
    if (this._childGone) return;
    this._childGone = true;
    this._handleGone(code, signal);
  }

  _handleGone(code, signal) {
    const uptime = Date.now() - this._startedAt;
    this.child = null;
    this.engineAlive = false;
    this._readyGateResolve?.();
    this._snapshotPromise = null;

    // Reject all pending requests.
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new EngineUnavailableError(`engine exited (${code}/${signal}) while handling ${p.method}`));
    }
    this.pending.clear();

    this.log.warn(`engine exited code=${code} signal=${signal} uptime=${uptime}ms`);
    this.emit("exit", { code, signal });

    if (this.stopping) return;
    // Graceful exit (code 0) is a commanded restart (import/restore) or a
    // clean engine-side decision: restart quickly without escalating backoff.
    // Non-zero codes / signals count as crashes and back off exponentially.
    if (signal === null && code === 0) this._restartAttempts = 0;
    else if (uptime > STABLE_UPTIME_MS) this._restartAttempts = 0;
    else this._restartAttempts += 1;
    const backoff = Math.min(RESTART_BASE_MS * 2 ** this._restartAttempts, RESTART_MAX_MS);
    this._scheduleRestart(backoff);
  }

  // -------------------------------------------------------------------- IPC

  _onMessage(msg) {
    if (!msg || typeof msg !== "object" || typeof msg.kind !== "string") {
      this.log.warn(`ignoring malformed engine message: ${JSON.stringify(msg)?.slice(0, 200)}`);
      return;
    }
    switch (msg.kind) {
      case "ready": {
        this.session = msg.session ?? this.session;
        this.version = typeof msg.version === "number" ? msg.version : this.version;
        if (msg.snapshot != null) this.snapshot = msg.snapshot;
        this.gameVersion = msg.snapshot?.gameVersion ?? msg.state?.gameVersion ?? this.gameVersion;
        this.engineAlive = true;
        this.readyOnce = true;
        this._readyGateResolve?.();
        this.log.info(
          `engine ready session=${this.session} version=${this.version} gameVersion=${this.gameVersion ?? "?"}`,
        );
        this.emit("ready", {
          session: this.session,
          version: this.version,
          snapshot: this.snapshot,
          state: msg.state,
        });
        break;
      }
      case "response": {
        const p = this.pending.get(msg.id);
        if (!p) return; // late reply after timeout/exit
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new CommandError(String(msg.error ?? "engine command failed")));
        break;
      }
      case "sync": {
        // Stale sync from a previous session is dropped.
        if (msg.session && this.session && msg.session !== this.session) return;
        if (typeof msg.version === "number") this.version = msg.version;
        if (msg.snapshot != null) this.snapshot = msg.snapshot;
        this.emit("sync", msg);
        break;
      }
      default:
        this.log.warn(`unknown engine message kind: ${msg.kind}`);
    }
  }

  /**
   * Send a request to the engine; resolves with the result payload.
   * Commands sent while the current child is booting wait for its ready gate.
   */
  async request(method, params = {}, { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = {}) {
    const child = this.child;
    if (!child || !this.engineAlive) {
      throw new EngineUnavailableError("engine is not running");
    }
    const id = `gw-${process.pid}-${++this.reqSeq}`;
    await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new EngineUnavailableError(`engine not ready within ${timeoutMs}ms (method=${method})`));
      }, timeoutMs);
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const readyGate = this._readyGate ?? Promise.resolve();
      readyGate.then(finish, finish);
    });
    if (this.child !== child || !this.engineAlive) {
      throw new EngineUnavailableError("engine restarted before request was sent");
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new EngineUnavailableError(`engine request timeout after ${timeoutMs}ms (method=${method})`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      try {
        child.send({ kind: "request", id, method, params });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new EngineUnavailableError(`failed to send to engine: ${err.message}`));
      }
    });
  }

  /**
   * Fetch a fresh snapshot from the engine and notify pending consumers.
   *
   * The ready snapshot is only valid at engine boot (version 1); incremental
   * sync messages do not carry a full snapshot, so caching that initial
   * snapshot while advancing `version` would pair a current version envelope
   * with stale state. Always ask the engine, coalescing concurrent callers.
   */
  ensureSnapshot({ timeoutMs = 60_000 } = {}) {
    if (!this._snapshotPromise) {
      this._snapshotPromise = this.request("getSnapshot", {}, { timeoutMs })
        .then((res) => {
          if (res && res.session) {
            if (!this.session || res.session === this.session) {
              if (res.snapshot != null) this.snapshot = res.snapshot;
              if (typeof res.version === "number") this.version = res.version;
              this.session = res.session;
              if (res.snapshot?.gameVersion) this.gameVersion = res.snapshot.gameVersion;
              this.emit("snapshot", res);
            }
          }
          return res?.snapshot ?? null;
        })
        .finally(() => {
          this._snapshotPromise = null;
        });
    }
    return this._snapshotPromise;
  }
}

/**
 * First-boot seeding: copy the legacy save into the data dir atomically.
 * Only when: the data dir did not exist before gateway startup (i.e. first
 * boot), no current save exists, and BITBURNER_NO_LEGACY_IMPORT !== "1".
 * The legacy file is read-only input and is never modified.
 *
 * `dataDirExisted` must be captured before any mkdir() — pass it from the
 * entrypoint.
 */
export function ensureInitialSave(config, dataDirExisted, log) {
  const savePath = path.join(config.dataDir, "bitburnerSave.json.gz");
  const seedMarker = path.join(config.dataDir, ".legacy-seed-done");
  // A marker (not "did the data dir exist") decides first boot: the service
  // script and log redirection may create dataDir before node starts. Without
  // the marker, a fresh install would never import the legacy save. Once the
  // seed decision has been made (imported, no legacy file, or disabled), the
  // marker prevents re-importing after a user resets to a new game.
  if (existsSync(seedMarker)) return false;
  mkdirSync(config.dataDir, { recursive: true });
  const markDone = () => {
    try {
      writeFileSync(seedMarker, `${new Date().toISOString()}\n`, "utf8");
    } catch (err) {
      log.warn(`could not write legacy seed marker: ${err?.message || err}`);
    }
  };
  if (existsSync(savePath)) {
    markDone();
    return false;
  }
  if (config.noLegacyImport) {
    markDone();
    return false;
  }
  if (!existsSync(config.legacySavePath)) {
    if (config.packaged) {
      log.info(`legacy save not found at ${config.legacySavePath}; starting with a fresh game`);
    } else {
      log.warn(
        `legacy save not found at ${config.legacySavePath}; starting with a fresh game (set BITBURNER_NO_LEGACY_IMPORT=1 to silence)`,
      );
    }
    markDone();
    return false;
  }
  const tmpPath = `${savePath}.import-${process.pid}.tmp`;
  copyFileSync(config.legacySavePath, tmpPath);
  renameSync(tmpPath, savePath); // atomic on the same filesystem
  const size = statSync(savePath).size;
  markDone();
  log.info(`legacy save imported as initial save: ${config.legacySavePath} -> ${savePath} (${size} bytes)`);
  return true;
}
