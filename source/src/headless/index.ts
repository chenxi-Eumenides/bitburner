/**
 * Phase-0 CLI entry for the headless Bitburner engine (DESIGN.md section 11).
 *
 * Build:  see webpack.server.config.js / tools/build-server.sh
 * Run:    node server-build/server.js [options]
 *
 * Options:
 *   --data-dir <dir>        Save directory (default: ./server-data, or BITBURNER_DATA_DIR)
 *   --import-save <file>    Copy an official save file into the server save slot first
 *   --run-seconds <n>       Stop gracefully (with save) after n seconds, exit 0
 *   --noscript              Do not restore running scripts (original ?noscript behavior)
 *   --checkpoint-ms <n>     Periodic saveGame(false) interval (default 5000, 0 disables)
 *   --log-pump-ms <n>       Script/terminal log pump interval (default 1000, 0 disables)
 *   --exec <command>        Run a terminal command after startup (repeatable)
 *   --state-log <sec>       Print a one-line state summary every n seconds (default 0 = off)
 *   --end-tutorial          End the interactive tutorial right after startup (new games only)
 *   --quiet                 Do not mirror ServerEvents to the console
 *
 * Library mode: set BITBURNER_HEADLESS_LIBRARY=1 to require this bundle and
 * use createHeadlessServer()/main programmatically (used by tools/verify-phase0.mjs).
 */

import "./node-globals";

import { createHeadlessServer, type HeadlessServer } from "./Server";
import { importSaveFromFile } from "./db";
import { ServerEvents, type ServerEvent } from "./events";

interface CliOptions {
  dataDir?: string;
  importSave?: string;
  runSeconds?: number;
  skipScriptLoad: boolean;
  checkpointMs?: number;
  logPumpMs?: number;
  execs: string[];
  stateLogSeconds: number;
  endTutorial: boolean;
  quiet: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { skipScriptLoad: false, execs: [], stateLogSeconds: 0, endTutorial: false, quiet: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const next = (): string => {
      index++;
      if (index >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[index];
    };
    switch (arg) {
      case "--data-dir":
        options.dataDir = next();
        break;
      case "--import-save":
        options.importSave = next();
        break;
      case "--run-seconds":
        options.runSeconds = Number(next());
        break;
      case "--noscript":
        options.skipScriptLoad = true;
        break;
      case "--checkpoint-ms":
        options.checkpointMs = Number(next());
        break;
      case "--log-pump-ms":
        options.logPumpMs = Number(next());
        break;
      case "--exec":
        options.execs.push(next());
        break;
      case "--state-log":
        options.stateLogSeconds = Number(next());
        break;
      case "--end-tutorial":
        options.endTutorial = true;
        break;
      case "--quiet":
        options.quiet = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

function stateLine(server: HeadlessServer): string {
  const state = server.getState();
  const scripts = state.scripts.map((script) => `${script.filename}#${script.pid}`).join(",");
  return (
    `[state] playtimeMs=${Math.round(state.player.totalPlaytime)} money=${state.player.money.toFixed(0)} ` +
    `hack=${state.player.hacking} servers=${state.servers.length} runningScripts=[${scripts}] ` +
    `lastSave=${state.player.lastSave}`
  );
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const options = parseArgs(argv);
  if (options.dataDir !== undefined) {
    process.env.BITBURNER_DATA_DIR = options.dataDir;
  }
  if (options.importSave !== undefined) {
    await importSaveFromFile(options.importSave);
    console.log(`[headless] imported save from ${options.importSave} into ${process.env.BITBURNER_DATA_DIR ?? "./server-data"}`);
  }

  if (!options.quiet) {
    ServerEvents.subscribe((event: ServerEvent) => {
      console.log(`[event] ${JSON.stringify(event)}`);
    });
  }

  const server = createHeadlessServer();
  server.onEvent((event) => {
    if (event.type === "offlineProgress") {
      console.log(
        `[headless] offline progress settled: offlineForMs=${Math.round(event.timeOfflineMs)} ` +
          `hackingIncome=${event.hackingIncome.toFixed(0)} hacknet=${event.hacknetProduction.toFixed(0)} ` +
          `reputation=${event.reputation.toFixed(2)}`,
      );
    }
  });

  await server.start({
    skipScriptLoad: options.skipScriptLoad,
    checkpointMs: options.checkpointMs,
    logPumpMs: options.logPumpMs,
  });
  if (options.endTutorial && !server.wasLoadedFromSave()) {
    server.endTutorial();
    console.log("[headless] interactive tutorial ended (--end-tutorial)");
  }
  console.log(
    `[headless] engine started (loadedFromSave=${server.wasLoadedFromSave()}, checkpointMs=${
      options.checkpointMs ?? 5000
    }, logPumpMs=${options.logPumpMs ?? 1000})`,
  );

  for (const command of options.execs) {
    console.log(`[headless] exec: ${command}`);
    const result = await server.executeCommand(command);
    if (!result.ok) {
      console.error(`[headless] exec failed: ${command}: ${result.error}`);
    }
  }

  let stateTimer: NodeJS.Timeout | null = null;
  if (options.stateLogSeconds > 0) {
    stateTimer = setInterval(() => console.log(stateLine(server)), options.stateLogSeconds * 1000);
  }

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[headless] received ${signal}, saving and stopping...`);
    if (stateTimer !== null) clearInterval(stateTimer);
    await server.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  if (options.runSeconds !== undefined && options.runSeconds > 0) {
    setTimeout(() => {
      console.log(`[headless] run-seconds elapsed, saving and stopping...`);
      void server.stop().then(() => process.exit(0));
    }, options.runSeconds * 1000);
  }

  console.log(`[headless] state: ${stateLine(server)}`);
}

if (process.env.BITBURNER_HEADLESS_LIBRARY !== "1") {
  main().catch((error) => {
    console.error("[headless] fatal:", error);
    process.exit(1);
  });
}

export { createHeadlessServer };
export { createEngineHost, type EngineHost, type EngineHostOptions } from "./host";
export { captureViewSnapshot, type ViewSnapshot } from "./view";
export { diffSnapshot, type Patch } from "./sync";
export {
  createCommandRunner,
  type CommandRequest,
  type CommandOutcome,
  type CommandReply,
  type ProtocolEvent,
} from "./commands";
