/**
 * Server-side bridge for browser UI scripts (.bui).
 *
 * .bui files are never executed by the engine. The browser sandbox calls
 * `rns.*`, which is forwarded through the command FIFO to this module. Each
 * allowed call reuses the original Netscript implementation with a synthetic
 * worker context bound to the .bui file's server/file. This preserves the
 * original parameter validation, unlock/access checks, error messages, logs
 * and return values while keeping the writable surface limited to the
 * explicit whitelist in BrowserUi/protocol.ts.
 */
import { GetServer } from "../Server/AllServers";
import type { BaseServer } from "../Server/BaseServer";
import { ns } from "../NetscriptFunctions";
import type { NetscriptContext } from "../Netscript/APIWrapper";
import type { WorkerScript } from "../Netscript/WorkerScript";
import { RunningScript } from "../Script/RunningScript";
import type { ScriptArg } from "@nsdefs";
import type { TextFilePath } from "../Paths/TextFilePath";
import { resolveBuiFilePath } from "../Paths/BuiFilePath";
import { isAllowedBuiRnsPath, type BuiRnsResult } from "../ui/BrowserUi/protocol";

export interface BuiFileBinding {
  server: BaseServer;
  filename: TextFilePath;
}

export function resolveBuiFile(hostname: string, filename: string): BuiFileBinding {
  if (typeof hostname !== "string" || hostname.length === 0) {
    throw new Error("hostname must be a non-empty string");
  }
  const path = resolveBuiFilePath(filename);
  if (!path) throw new Error(`不是有效的 .bui 文件路径：${filename}`);
  const server = GetServer(hostname);
  if (!server) throw new Error(`服务器不存在：${hostname}`);
  if (!server.getContentFile(path)) throw new Error(`在 ${hostname} 上找不到 UI 脚本：${filename}`);
  return { server, filename: path };
}

interface BuiContext {
  workerScript: WorkerScript;
  ctx: NetscriptContext;
  logs: string[];
}

function createBuiContext(server: BaseServer, filename: string, args: ScriptArg[], functionPath: string[]): BuiContext {
  const logs: string[] = [];
  const scriptRef = new RunningScript();
  scriptRef.filename = filename as never;
  scriptRef.args = args.slice();
  scriptRef.server = server.hostname;
  scriptRef.pid = -1;
  scriptRef.threads = 1 as never;
  scriptRef.ramUsage = Number.MAX_SAFE_INTEGER;
  scriptRef.dependencies = new Map();

  const record = (line: string): void => {
    logs.push(line);
    if (logs.length > 100) logs.shift();
  };

  const workerScript = {
    pid: -1,
    scriptRef,
    name: filename,
    hostname: server.hostname,
    stopFlag: false,
    runningFn: "",
    delay: null,
    delayReject: undefined,
    dynamicLoadedFns: {},
    dynamicRamUsage: 0,
    vars: null,
    atExit: null,
    disableLogs: {},
    shouldLog: () => true,
    getServer: () => server,
    log(func: string, txt?: () => string): void {
      if (func && typeof txt === "function") record(`${func}: ${txt()}`);
      else if (func) record(func);
      else if (typeof txt === "function") record(txt());
    },
    print(txt: unknown): void {
      record(typeof txt === "string" ? txt : String(txt));
    },
  } as unknown as WorkerScript;

  const functionPathString = functionPath.join(".");
  return {
    workerScript,
    logs,
    ctx: {
      workerScript,
      function: functionPath[functionPath.length - 1] ?? "",
      functionPath: functionPathString,
    },
  };
}

export async function runBuiRnsCall(payload: Record<string, unknown>): Promise<BuiRnsResult> {
  const hostname = typeof payload.hostname === "string" ? payload.hostname : "";
  const filename = typeof payload.filename === "string" ? payload.filename : "";
  const rawPath = payload.path;
  if (!Array.isArray(rawPath) || rawPath.length === 0 || !rawPath.every((part) => typeof part === "string")) {
    throw new Error("payload.path must be a non-empty array of strings");
  }
  const path = rawPath;
  if (!isAllowedBuiRnsPath(path)) {
    throw new Error(`rns.${path.join(".")} 不可用于浏览器 UI 脚本`);
  }
  if (path.join(".") === "port.nextWrite") {
    throw new Error("rns.port.nextWrite is handled by the browser bridge");
  }

  const binding = resolveBuiFile(hostname, filename);
  const rawArgs = payload.args;
  if (rawArgs !== undefined && !Array.isArray(rawArgs)) throw new Error("payload.args must be an array");
  if (Array.isArray(rawArgs) && rawArgs.length > 32) throw new Error("rns 调用参数数量过多");
  const args = (rawArgs ?? []) as ScriptArg[];

  let target: unknown = ns;
  for (const part of path) {
    if (target === null || typeof target !== "object") {
      throw new Error(`未知的 rns 方法：rns.${path.join(".")}`);
    }
    target = (target as Record<string, unknown>)[part];
  }
  if (typeof target !== "function") {
    throw new Error(`未知的 rns 方法：rns.${path.join(".")}`);
  }

  const { ctx, logs } = createBuiContext(binding.server, binding.filename, args.slice(), path);
  const fn = target as (context: NetscriptContext, ...callArgs: unknown[]) => unknown;
  const result: unknown = fn(ctx, ...args);
  const value: unknown = await Promise.resolve(result);
  return { value, logs };
}
