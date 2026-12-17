import { vsprintf, sprintf } from "sprintf-js";
import { currentNodeMults } from "./BitNode/BitNodeMultipliers";
import { CONSTANTS } from "./Constants";
import {
  calculateHackingChance,
  calculateHackingExpGain,
  calculatePercentMoneyHacked,
  calculateHackingTime,
  calculateGrowTime,
  calculateWeakenTime,
} from "./Hacking";
import { netscriptCanGrow, netscriptCanWeaken } from "./Hacking/netscriptCanHack";
import { Terminal } from "./Terminal";
import { Player } from "@player";
import {
  CityName,
  CodingContractName,
  CompletedProgramName,
  CrimeType,
  FactionWorkType,
  GymType,
  JobName,
  JobField,
  type LiteratureName,
  LocationName,
  ToastVariant,
  UniversityClassType,
  CompanyName,
  FactionName,
  type MessageFilename,
  PositionType,
  OrderType,
  BladeburnerActionType,
  SpecialBladeburnerActionTypeForSleeve,
  GangTaskNameEnum,
  GangMemberUpgradeNameEnum,
  HashUpgradeEnum,
} from "@enums";
import { PromptEvent } from "./ui/React/PromptManager";
import { GetServer } from "./Server/AllServers";
import {
  numCycleForGrowth,
  numCycleForGrowthCorrected,
  processSingleServerGrowth,
  getWeakenEffect,
} from "./Server/ServerHelpers";
import { influenceStockThroughServerGrow } from "./StockMarket/PlayerInfluencing";
import { runScriptFromScript } from "./NetscriptWorker";
import { killWorkerScript, killWorkerScriptByPid } from "./Netscript/killWorkerScript";
import { workerScripts } from "./Netscript/WorkerScripts";
import { WorkerScript } from "./Netscript/WorkerScript";
import { helpers, wrapUserNode } from "./Netscript/NetscriptHelpers";
import {
  formatExp,
  formatNumberNoSuffix,
  formatMoney,
  formatPercent,
  formatRam,
  formatSecurity,
  formatThreads,
} from "./ui/formatNumber";
import { convertTimeMsToTimeElapsedString } from "./utils/StringHelperFunctions";
import { roundToTwo } from "./utils/helpers/roundToTwo";
import { arrayToString } from "./utils/helpers/ArrayHelpers";
import { NetscriptGang } from "./NetscriptFunctions/Gang";
import { NetscriptGo } from "./NetscriptFunctions/Go";
import { NetscriptSleeve } from "./NetscriptFunctions/Sleeve";
import { NetscriptExtra } from "./NetscriptFunctions/Extra";
import { NetscriptHacknet } from "./NetscriptFunctions/Hacknet";
import { NetscriptStanek } from "./NetscriptFunctions/Stanek";
import { NetscriptInfiltration } from "./NetscriptFunctions/Infiltration";
import { NetscriptUserInterface } from "./NetscriptFunctions/UserInterface";
import { NetscriptBladeburner } from "./NetscriptFunctions/Bladeburner";
import { NetscriptCodingContract } from "./NetscriptFunctions/CodingContract";
import { NetscriptCorporation } from "./NetscriptFunctions/Corporation";
import { NetscriptFormulas } from "./NetscriptFunctions/Formulas";
import { NetscriptStockMarket } from "./NetscriptFunctions/StockMarket";
import { NetscriptGrafting } from "./NetscriptFunctions/Grafting";
import type { NS, RecentScript, ProcessInfo, NSEnums, Server as NSInterfaceServer } from "@nsdefs";
import { NetscriptSingularity } from "./NetscriptFunctions/Singularity";
import { NetscriptCloud } from "./NetscriptFunctions/Cloud";

import { dialogBoxCreate } from "./ui/React/DialogBox";
import { SnackbarEvents } from "./ui/React/Snackbar";
import { matchScriptPathExact } from "./utils/helpers/scriptKey";

import { Flags } from "./NetscriptFunctions/Flags";
import { calculateCurrentShareBonus, ShareBonusTime, startSharing } from "./NetworkShare/Share";
import { recentScripts } from "./Netscript/RecentScripts";
import { InternalAPI, setRemovedFunctions, NSProxy } from "./Netscript/APIWrapper";
import { INetscriptExtra } from "./NetscriptFunctions/Extra";
import { ScriptDeath } from "./Netscript/ScriptDeath";
import { getBitNodeMultipliers } from "./BitNode/BitNode";
import { assert, assertArray, assertString, assertObject } from "./utils/TypeAssertion";
import { escapeRegExp } from "lodash";
import { FilePath, resolveFilePath } from "./Paths/FilePath";
import { hasScriptExtension } from "./Paths/ScriptFilePath";
import { hasTextExtension } from "./Paths/TextFilePath";
import { ContentFilePath } from "./Paths/ContentFile";
import { hasContractExtension } from "./Paths/ContractFilePath";
import { getRamCost, RamCostConstants } from "./Netscript/RamCostGenerator";
import { getEnumHelper } from "./utils/EnumHelper";
import { ServerConstants } from "./Server/data/Constants";
import { assertFunctionWithNSContext } from "./Netscript/TypeAssertion";
import { Page, Router } from "./ui/Router";
import { getDarknetPropertiesForDeprecationSupport, NetscriptDarknet } from "./NetscriptFunctions/Darknet";
import { canAccessBitNodeFeature } from "./BitNode/BitNodeUtils";
import { validBitNodes } from "./BitNode/Constants";
import { isIPAddress } from "./Types/strings";
import { compile } from "./NetscriptJSEvaluator";
import { Script } from "./Script/Script";
import { NetscriptFormat } from "./NetscriptFunctions/Format";
import { checkDarknetServer } from "./DarkNet/effects/offlineServerHandling";
import { DarknetServer } from "./Server/DarknetServer";
import { FragmentTypeEnum } from "./CotMG/FragmentType";
import { exampleDarknetServerData, ResponseCodeEnum } from "./DarkNet/Enums";
import { renderToStaticMarkup } from "react-dom/server";
import { Literatures } from "./Literature/Literatures";
import { Messages } from "./Message/MessageHelpers";
import { deprecationWarning, setDeprecatedProperties } from "./utils/DeprecationHelper";
import { NetscriptPort } from "./NetscriptFunctions/Port";

export const enums: NSEnums = {
  CityName,
  CrimeType,
  FactionWorkType,
  GymType,
  JobName,
  JobField,
  LocationName,
  ToastVariant,
  UniversityClassType,
  CompanyName,
  FactionName,
  CodingContractName,
  PositionType,
  OrderType,
  BladeburnerActionType,
  SpecialBladeburnerActionTypeForSleeve,
  FragmentType: FragmentTypeEnum,
  DarknetResponseCode: ResponseCodeEnum,
  ProgramName: CompletedProgramName,
  GangTaskName: GangTaskNameEnum,
  GangMemberUpgradeName: GangMemberUpgradeNameEnum,
  HacknetServerHashUpgrade: HashUpgradeEnum,
};
for (const val of Object.values(enums)) Object.freeze(val);
Object.freeze(enums);

export type NSFull = Readonly<Omit<NS & INetscriptExtra, "pid" | "args" | "enums">>;

export const ns: InternalAPI<NSFull> = {
  singularity: NetscriptSingularity(),
  format: NetscriptFormat(),
  gang: NetscriptGang(),
  go: NetscriptGo(),
  dnet: NetscriptDarknet(),
  bladeburner: NetscriptBladeburner(),
  codingcontract: NetscriptCodingContract(),
  sleeve: NetscriptSleeve(),
  corporation: NetscriptCorporation(),
  stanek: NetscriptStanek(),
  infiltration: NetscriptInfiltration(),
  ui: NetscriptUserInterface(),
  formulas: NetscriptFormulas(),
  stock: NetscriptStockMarket(),
  grafting: NetscriptGrafting(),
  hacknet: NetscriptHacknet(),
  cloud: NetscriptCloud(),
  port: NetscriptPort(),

  sprintf: (ctx, _format, ...args) => {
    const format = helpers.string(ctx, "format", _format);
    return sprintf(format, ...args);
  },
  vsprintf: (ctx, _format, _args) => {
    const format = helpers.string(ctx, "format", _format);
    if (!Array.isArray(_args)) {
      throw helpers.errorMessage(ctx, `参数必须是数组。`);
    }
    return vsprintf(format, _args);
  },
  scan: (ctx, _host, _returnOpts) => {
    const returnOpts = helpers.hostReturnOptions(_returnOpts);
    const [server, host] = helpers.getServer(ctx, _host);
    const out: string[] = [];
    if (!server) {
      return out;
    }
    for (const neighborHostname of server.serversOnNetwork) {
      const neighborServer = GetServer(neighborHostname);
      if (neighborServer === null) {
        throw helpers.errorMessage(
          ctx,
          `${neighborHostname} 位于 ${server.hostname} 的网络中，但无法找到其数据`,
        );
      }
      if (neighborServer instanceof DarknetServer) continue;
      const entry = helpers.returnServerID(neighborServer, returnOpts);
      if (entry === null) continue;
      out.push(entry);
    }
    helpers.log(ctx, () => `为 ${host} 返回了 ${out.length} 个连接`);
    return out;
  },
  hasTorRouter: () => Player.hasTorRouter(),
  hack: (ctx, _host?, opts?) => {
    return helpers.hack(ctx, _host, false, opts);
  },
  hackAnalyzeThreads: (ctx, _host, _hackAmount) => {
    const hackAmount = helpers.number(ctx, "hackAmount", _hackAmount);

    // Check argument validity
    const server = helpers.getNormalServer(ctx, _host);
    if (isNaN(hackAmount)) {
      throw helpers.errorMessage(
        ctx,
        `传入 hackAnalyzeThreads 的 hackAmount 参数无效：${hackAmount}。必须是数字。`,
      );
    }

    if (hackAmount < 0 || hackAmount > server.moneyAvailable) {
      return -1;
    } else if (hackAmount === 0) {
      return 0;
    }

    const percentHacked = calculatePercentMoneyHacked(server, Player);

    if (percentHacked === 0 || server.moneyAvailable === 0) {
      return -1; // To prevent returning infinity below
    }

    return hackAmount / (server.moneyAvailable * percentHacked);
  },
  hackAnalyze: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);

    return calculatePercentMoneyHacked(server, Player);
  },
  hackAnalyzeSecurity: (ctx, _threads, _host?) => {
    let threads = helpers.number(ctx, "threads", _threads);
    if (_host) {
      const server = helpers.getNormalServer(ctx, _host);

      const percentHacked = calculatePercentMoneyHacked(server, Player);

      if (percentHacked > 0) {
        // thread count is limited to the maximum number of threads needed
        threads = Math.min(threads, Math.ceil(1 / percentHacked));
      }
    }

    return ServerConstants.ServerFortifyAmount * threads;
  },
  hackAnalyzeChance: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);

    return calculateHackingChance(server, Player);
  },
  sleep: (ctx, _time = 0) => {
    const time = helpers.number(ctx, "time", _time);
    helpers.log(ctx, () => `睡眠 ${convertTimeMsToTimeElapsedString(time, true)}。`);
    return helpers.netscriptDelay(ctx, time).then(function () {
      return Promise.resolve(true);
    });
  },
  asleep: (ctx, _time = 0) => {
    const time = helpers.number(ctx, "time", _time);
    helpers.log(ctx, () => `睡眠 ${convertTimeMsToTimeElapsedString(time, true)}。`);
    return new Promise((resolve) => setTimeout(() => resolve(true), time));
  },
  grow: (ctx, _host, opts?) => {
    const { threads, stock, additionalMsec } = helpers.validateHGWOptions(ctx, opts);

    const server = helpers.getNormalServer(ctx, _host);

    // No root access or skill level too low
    const canHack = netscriptCanGrow(server);
    if (!canHack.res) {
      throw helpers.errorMessage(ctx, canHack.msg || "");
    }

    const growTime = calculateGrowTime(server, Player) + additionalMsec / 1000.0;
    helpers.log(
      ctx,
      () =>
        `正在 '${server.hostname}' 上执行，耗时 ${convertTimeMsToTimeElapsedString(
          growTime * 1000,
          true,
        )}（t=${formatThreads(threads)}）。`,
    );
    return helpers.netscriptDelay(ctx, growTime * 1000).then(function () {
      const scripthost = GetServer(ctx.workerScript.hostname);
      if (scripthost === null) {
        throw helpers.errorMessage(ctx, `无法找到 WorkerScript 的主机。主机名：${ctx.workerScript.hostname}。`);
      }
      const moneyBefore = server.moneyAvailable;
      const growth = processSingleServerGrowth(server, threads, scripthost.cpuCores);
      const moneyAfter = server.moneyAvailable;
      ctx.workerScript.scriptRef.recordGrow(server.hostname, threads);
      const expGain = calculateHackingExpGain(server, Player) * threads;
      helpers.log(
        ctx,
        () =>
          `'${server.hostname}' 的可用资金增长了 ${formatPercent(growth - 1, 6)}。获得 ${formatExp(
            expGain,
          )} 黑客经验（t=${formatThreads(threads)}）。`,
      );
      ctx.workerScript.scriptRef.onlineExpGained += expGain;
      Player.gainHackingExp(expGain);
      if (stock) {
        influenceStockThroughServerGrow(server, moneyAfter - moneyBefore);
      }
      return Promise.resolve(server.moneyMax === 0 ? 0 : growth);
    });
  },
  growthAnalyze: (ctx, _host, _multiplier, _cores = 1) => {
    const mult = helpers.number(ctx, "multiplier", _multiplier);
    const cores = helpers.positiveInteger(ctx, "cores", _cores);

    // Check argument validity
    const server = helpers.getNormalServer(ctx, _host);
    if (!Number.isFinite(mult) || mult < 1) {
      throw helpers.errorMessage(ctx, `无效参数：multiplier 必须是有限数且 >= 1，当前为 ${mult}。`);
    }

    return numCycleForGrowth(server, mult, cores);
  },
  growthAnalyzeSecurity: (ctx, _threads, _host?, _cores = 1) => {
    let threads = helpers.number(ctx, "threads", _threads);
    if (_host) {
      const cores = helpers.number(ctx, "cores", _cores);
      const server = helpers.getNormalServer(ctx, _host);

      const maxThreadsNeeded = Math.ceil(
        numCycleForGrowthCorrected(server, server.moneyMax, server.moneyAvailable, cores),
      );

      threads = Math.min(threads, maxThreadsNeeded);
    }

    return 2 * ServerConstants.ServerFortifyAmount * threads;
  },
  weaken: async (ctx, _host?, opts?) => {
    const { threads, additionalMsec } = helpers.validateHGWOptions(ctx, opts);

    const server = helpers.getNormalServer(ctx, _host);

    // No root access or skill level too low
    const canHack = netscriptCanWeaken(server);
    if (!canHack.res) {
      throw helpers.errorMessage(ctx, canHack.msg || "");
    }

    const weakenTime = calculateWeakenTime(server, Player) + additionalMsec / 1000.0;
    helpers.log(
      ctx,
      () =>
        `正在 '${server.hostname}' 上执行，耗时 ${convertTimeMsToTimeElapsedString(
          weakenTime * 1000,
          true,
        )}（t=${formatThreads(threads)}）`,
    );
    return helpers.netscriptDelay(ctx, weakenTime * 1000).then(function () {
      const scripthost = GetServer(ctx.workerScript.hostname);
      if (scripthost === null) {
        throw helpers.errorMessage(ctx, `无法找到 WorkerScript 的主机。主机名：${ctx.workerScript.hostname}。`);
      }
      const weakenAmt = getWeakenEffect(threads, scripthost.cpuCores);
      const securityBeforeWeaken = server.hackDifficulty;
      server.weaken(weakenAmt);
      const securityAfterWeaken = server.hackDifficulty;
      const securityReduction = securityBeforeWeaken - securityAfterWeaken;
      ctx.workerScript.scriptRef.recordWeaken(server.hostname, threads);
      const expGain = calculateHackingExpGain(server, Player) * threads;
      helpers.log(
        ctx,
        () =>
          `'${server.hostname}' 的安全等级已削弱至 ${server.hackDifficulty}。获得 ${formatExp(
            expGain,
          )} 黑客经验（t=${formatThreads(threads)}）`,
      );
      ctx.workerScript.scriptRef.onlineExpGained += expGain;
      Player.gainHackingExp(expGain);
      // Account for hidden multiplier in Server.weaken()
      return Promise.resolve(securityReduction);
    });
  },
  weakenAnalyze: (ctx, _threads, _cores = 1) => {
    const threads = helpers.number(ctx, "threads", _threads);
    const cores = helpers.number(ctx, "cores", _cores);
    return getWeakenEffect(threads, cores);
  },
  share: (ctx) => {
    const threads = ctx.workerScript.scriptRef.threads;
    const hostname = ctx.workerScript.hostname;
    helpers.log(ctx, () => `正在 ${hostname} 上共享 ${threads} 个线程。`);
    const end = startSharing(threads, ctx.workerScript.getServer().cpuCores);
    return helpers.netscriptDelay(ctx, ShareBonusTime).finally(function () {
      helpers.log(ctx, () => `已完成在 ${hostname} 上共享 ${threads} 个线程。`);
      end();
    });
  },
  getSharePower: () => {
    return calculateCurrentShareBonus();
  },
  print: (ctx, ...args) => {
    if (args.length === 0) {
      throw helpers.errorMessage(ctx, "至少需要 1 个参数。");
    }
    ctx.workerScript.print(helpers.argsToString(args));
  },
  printf: (ctx, _format, ...args) => {
    const format = helpers.string(ctx, "format", _format);
    if (typeof format !== "string") {
      throw helpers.errorMessage(ctx, "第一个参数必须是格式字符串。");
    }
    ctx.workerScript.print(vsprintf(format, args));
  },
  tprint: (ctx, ...args) => {
    if (args.length === 0) {
      throw helpers.errorMessage(ctx, "至少需要 1 个参数。");
    }
    const str = helpers.argsToString(args);
    const color = helpers.getTextColor(str);
    switch (color) {
      case "error":
      case "success":
      case "warn":
      case "info": {
        Terminal[color](`${ctx.workerScript.name}: ${str}`);
        break;
      }
      case "primary": {
        Terminal.print(`${ctx.workerScript.name}: ${str}`);
        break;
      }
    }
  },
  tprintf: (ctx, _format, ...args) => {
    const format = helpers.string(ctx, "format", _format);
    const str = vsprintf(format, args);
    const color = helpers.getTextColor(str);
    switch (color) {
      case "error":
      case "success":
      case "warn":
      case "info": {
        Terminal[color](`${str}`);
        break;
      }
      case "primary": {
        Terminal.print(`${str}`);
        break;
      }
    }
  },
  clearLog: (ctx) => {
    ctx.workerScript.scriptRef.clearLog();
  },
  disableLog: (ctx, _fn) => {
    const fn = helpers.string(ctx, "fn", _fn);
    if (possibleLogs[fn] === undefined) {
      throw helpers.errorMessage(ctx, `无效参数：${fn}。`);
    }
    if (fn === "ALL") {
      ctx.workerScript.disableLogs = allDisabled;
      // No need to log here, it's been disabled.
    } else {
      // We don't track individual log entries when all are disabled.
      if (!ctx.workerScript.disableLogs["ALL"]) {
        ctx.workerScript.disableLogs[fn] = true;
        helpers.log(ctx, () => `已禁用 ${fn} 的日志`);
      }
    }
  },
  enableLog: (ctx, _fn) => {
    const fn = helpers.string(ctx, "fn", _fn);
    if (possibleLogs[fn] === undefined) {
      throw helpers.errorMessage(ctx, `无效参数：${fn}。`);
    }
    if (fn === "ALL") {
      ctx.workerScript.disableLogs = {};
      helpers.log(ctx, () => `已启用所有函数的日志`);
    } else {
      if (ctx.workerScript.disableLogs["ALL"]) {
        // As an optimization, we normally store only that key, but we have to
        // expand it out to all keys at this point.
        // Conveniently, possibleLogs serves as a model for "all keys disabled."
        ctx.workerScript.disableLogs = Object.assign({}, possibleLogs, { ALL: false, [fn]: false });
      } else {
        ctx.workerScript.disableLogs[fn] = false;
      }
      helpers.log(ctx, () => `已启用 ${fn} 的日志`);
    }
  },
  isLogEnabled: (ctx, _fn) => {
    const fn = helpers.string(ctx, "fn", _fn);
    if (possibleLogs[fn] === undefined) {
      throw helpers.errorMessage(ctx, `无效参数：${fn}。`);
    }
    return ctx.workerScript.shouldLog(fn);
  },
  getScriptLogs: (ctx, scriptID, host, ...scriptArgs) => {
    const ident = helpers.scriptIdentifier(ctx, scriptID, host, scriptArgs);
    const runningScriptObj = helpers.getRunningScript(ctx, ident);
    if (runningScriptObj == null) {
      helpers.log(ctx, () => helpers.getCannotFindRunningScriptErrorMessage(ident));
      return [] as string[];
    }

    return runningScriptObj.logs.map((x) => String(x));
  },
  nuke: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    if (server.hasAdminRights) {
      helpers.log(ctx, () => `已拥有 '${server.hostname}' 的 root 访问权限。`);
      return true;
    }
    if (!Player.hasProgram(CompletedProgramName.nuke)) {
      helpers.log(ctx, () => "你没有 NUKE.exe 病毒！");
      return false;
    }
    if (server.openPortCount < server.numOpenPortsRequired) {
      helpers.log(ctx, () => "打开的端口不足，无法使用 NUKE.exe 病毒。");
      return false;
    }
    server.hasAdminRights = true;
    helpers.log(ctx, () => `已在 '${server.hostname}' 上执行 NUKE.exe 病毒以获得 root 访问权限。`);
    return true;
  },
  brutessh: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    if (!Player.hasProgram(CompletedProgramName.bruteSsh)) {
      helpers.log(ctx, () => "你没有 BruteSSH.exe 程序！");
      return false;
    }
    if (!server.sshPortOpen) {
      helpers.log(ctx, () => `已在 '${server.hostname}' 上执行 BruteSSH.exe 以打开 SSH 端口（22）。`);
      server.sshPortOpen = true;
      ++server.openPortCount;
    } else {
      helpers.log(ctx, () => `'${server.hostname}' 上的 SSH 端口（22）已经打开。`);
    }
    return true;
  },
  ftpcrack: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    if (!Player.hasProgram(CompletedProgramName.ftpCrack)) {
      helpers.log(ctx, () => "你没有 FTPCrack.exe 程序！");
      return false;
    }
    if (!server.ftpPortOpen) {
      helpers.log(ctx, () => `已在 '${server.hostname}' 上执行 FTPCrack.exe 以打开 FTP 端口（21）。`);
      server.ftpPortOpen = true;
      ++server.openPortCount;
    } else {
      helpers.log(ctx, () => `'${server.hostname}' 上的 FTP 端口（21）已经打开。`);
    }
    return true;
  },
  relaysmtp: (ctx, _host) => {
    const server = helpers.getNormalServer(ctx, _host);
    if (!Player.hasProgram(CompletedProgramName.relaySmtp)) {
      helpers.log(ctx, () => "你没有 relaySMTP.exe 程序！");
      return false;
    }
    if (!server.smtpPortOpen) {
      helpers.log(ctx, () => `已在 '${server.hostname}' 上执行 relaySMTP.exe 以打开 SMTP 端口（25）。`);
      server.smtpPortOpen = true;
      ++server.openPortCount;
    } else {
      helpers.log(ctx, () => `'${server.hostname}' 上的 SMTP 端口（25）已经打开。`);
    }
    return true;
  },
  httpworm: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    if (!Player.hasProgram(CompletedProgramName.httpWorm)) {
      helpers.log(ctx, () => "你没有 HTTPWorm.exe 程序！");
      return false;
    }
    if (!server.httpPortOpen) {
      helpers.log(ctx, () => `已在 '${server.hostname}' 上执行 HTTPWorm.exe 以打开 HTTP 端口（80）。`);
      server.httpPortOpen = true;
      ++server.openPortCount;
    } else {
      helpers.log(ctx, () => `'${server.hostname}' 上的 HTTP 端口（80）已经打开。`);
    }
    return true;
  },
  sqlinject: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    if (!Player.hasProgram(CompletedProgramName.sqlInject)) {
      helpers.log(ctx, () => "你没有 SQLInject.exe 程序！");
      return false;
    }
    if (!server.sqlPortOpen) {
      helpers.log(ctx, () => `已在 '${server.hostname}' 上执行 SQLInject.exe 以打开 SQL 端口（1433）。`);
      server.sqlPortOpen = true;
      ++server.openPortCount;
    } else {
      helpers.log(ctx, () => `'${server.hostname}' 上的 SQL 端口（1433）已经打开。`);
    }
    return true;
  },
  run: (ctx, _scriptname, _thread_or_opt = 1, ..._args) => {
    const path = helpers.scriptPath(ctx, "scriptname", _scriptname, true);
    const runOpts = helpers.runOptions(ctx, _thread_or_opt);
    const args = helpers.scriptArgs(ctx, _args);
    const scriptServer = ctx.workerScript.getServer();

    return runScriptFromScript("run", scriptServer, path, args, ctx.workerScript, runOpts);
  },
  exec: (ctx, _scriptname, _host, _thread_or_opt = 1, ..._args) => {
    const path = helpers.scriptPath(ctx, "scriptname", _scriptname, true);
    const host = helpers.string(ctx, "host", _host);
    const runOpts = helpers.runOptions(ctx, _thread_or_opt);
    const args = helpers.scriptArgs(ctx, _args);
    const serverCheck = checkDarknetServer(ctx, host, {
      allowNonDarknet: true,
      requireAdminRights: true,
      requireSession: true,
      requireDirectConnection: true,
      backdoorBypasses: true,
    });
    if (!serverCheck.success) {
      return 0;
    }
    return runScriptFromScript("exec", serverCheck.server, path, args, ctx.workerScript, runOpts);
  },
  spawn: (ctx, _scriptname, _thread_or_opt = 1, ..._args) => {
    const path = helpers.scriptPath(ctx, "scriptname", _scriptname, true);
    const runOpts = helpers.spawnOptions(ctx, _thread_or_opt);
    const args = helpers.scriptArgs(ctx, _args);
    const spawnCb = () => {
      if (Router.page() === Page.BitVerse) {
        helpers.log(ctx, () => `由于你位于 Bitverse，脚本执行已取消。`);
        return;
      }
      const scriptServer = GetServer(ctx.workerScript.hostname);
      if (scriptServer == null) {
        throw helpers.errorMessage(ctx, `无法找到服务器 ${ctx.workerScript.hostname}`);
      }

      return runScriptFromScript("spawn", scriptServer, path, args, ctx.workerScript, runOpts);
    };

    if (runOpts.spawnDelay !== 0) {
      setTimeout(spawnCb, runOpts.spawnDelay);
      helpers.log(ctx, () => `将在 ${runOpts.spawnDelay} 毫秒后执行 '${path}'`);
    }

    helpers.log(ctx, () => "即将退出...");
    killWorkerScript(ctx.workerScript);

    if (runOpts.spawnDelay === 0) {
      helpers.log(ctx, () => `立即执行 '${path}'`);
      spawnCb();
    }
    // This prevents error messages about statements after the spawn()
    // trying to be executed when the script is dead.
    throw new ScriptDeath(ctx.workerScript);
  },
  self: (ctx) => {
    const runningScript = helpers.getRunningScript(ctx, ctx.workerScript.pid);
    if (runningScript == null) throw helpers.errorMessage(ctx, "无法找到正在运行的脚本。这是一个 bug。");
    return helpers.createPublicRunningScript(runningScript, ctx.workerScript);
  },
  kill: (ctx, scriptID, _host?, ...scriptArgs) => {
    const ident = helpers.scriptIdentifier(ctx, scriptID, _host, scriptArgs);
    let res;
    const killByPid = typeof ident === "number";
    if (killByPid) {
      // Kill by pid
      res = killWorkerScriptByPid(ident, ctx.workerScript);
    } else {
      // Kill by filename/host
      if (scriptID === undefined) {
        throw helpers.errorMessage(ctx, "用法：kill(scriptname, server, [arg1], [arg2]...)");
      }

      const byPid = helpers.getRunningScriptsByArgs(ctx, ident.scriptname, ident.host, ident.args);
      if (byPid === null) {
        helpers.log(ctx, () => helpers.getCannotFindRunningScriptErrorMessage(ident));
        return false;
      }

      res = true;
      for (const pid of byPid.keys()) {
        res &&= killWorkerScriptByPid(pid, ctx.workerScript);
      }
    }

    if (res) {
      if (killByPid) {
        helpers.log(ctx, () => `正在杀死 PID 为 ${ident} 的脚本`);
      } else {
        helpers.log(ctx, () => `正在杀死 '${ident.host}' 上的 '${scriptID}'，参数：${arrayToString(scriptArgs)}。`);
      }
      return true;
    } else {
      if (killByPid) {
        helpers.log(ctx, () => `没有 PID 为 ${ident} 的脚本`);
      } else {
        helpers.log(
          ctx,
          () => `内部错误：杀死 '${ident.host}' 上的 '${scriptID}' 失败，参数：${arrayToString(scriptArgs)}`,
        );
      }
      return false;
    }
  },
  killall: (ctx, _host?, _safetyGuard = true) => {
    const safetyGuard = !!_safetyGuard;
    const [server, host] = helpers.getServer(ctx, _host);
    if (!server) return false;
    let scriptsKilled = 0;

    for (const byPid of server.runningScriptMap.values()) {
      for (const pid of byPid.keys()) {
        if (safetyGuard && pid == ctx.workerScript.pid) continue;
        killWorkerScriptByPid(pid, ctx.workerScript);
        ++scriptsKilled;
      }
    }
    helpers.log(ctx, () => `正在杀死 '${host}' 上的所有脚本。`);

    return scriptsKilled > 0;
  },
  exit: (ctx) => {
    helpers.log(ctx, () => "正在退出...");
    killWorkerScript(ctx.workerScript);
    throw new ScriptDeath(ctx.workerScript);
  },
  scp: (ctx, _files, _destination, _source) => {
    const destination = helpers.string(ctx, "destination", _destination);
    const source = helpers.string(ctx, "source", _source ?? ctx.workerScript.hostname);
    const destinationCheck = checkDarknetServer(ctx, destination, {
      allowNonDarknet: true,
      requireAdminRights: true,
      requireSession: true,
    });
    if (!destinationCheck.success) {
      return false;
    }
    const destServer = destinationCheck.server;
    const [sourceServer] = helpers.getServer(ctx, source);
    if (!sourceServer) {
      return false;
    }
    const files = Array.isArray(_files) ? _files : [_files];
    const litFiles: FilePath[] = [];
    const contentFiles: ContentFilePath[] = [];
    // First loop through filenames to find all errors before moving anything.
    for (const file of files) {
      const path = helpers.filePath(ctx, "files", file);
      if (hasScriptExtension(path) || hasTextExtension(path)) {
        contentFiles.push(path);
        continue;
      }
      if (!path.endsWith(".lit")) {
        throw helpers.errorMessage(
          ctx,
          `无法传输 ${path}：scp 只能用于脚本、文本和 .lit 文件`,
        );
      }
      litFiles.push(path);
    }

    let noFailures = true;
    // --- Scripts and Text Files---
    for (const contentFilePath of contentFiles) {
      const sourceContentFile = sourceServer.getContentFile(contentFilePath);
      if (!sourceContentFile) {
        helpers.log(ctx, () => `文件 '${contentFilePath}' 不存在。`);
        noFailures = false;
        continue;
      }
      // Overwrite script if it already exists
      const result = destServer.writeToContentFile(contentFilePath, sourceContentFile.content);
      helpers.log(ctx, () => `已将文件 ${contentFilePath} 从 ${sourceServer.hostname} 复制到 ${destServer.hostname}`);
      if (result.overwritten) {
        helpers.log(ctx, () => `警告：${contentFilePath} 已在 ${destServer.hostname} 上被覆盖`);
      }
    }

    // --- Literature Files ---
    for (const litFilePath of litFiles) {
      const sourceMessage = sourceServer.messages.find((message) => message === litFilePath);
      if (!sourceMessage) {
        helpers.log(ctx, () => `文件 '${litFilePath}' 不存在。`);
        noFailures = false;
        continue;
      }

      const destMessage = destServer.messages.find((message) => message === litFilePath);
      if (destMessage) {
        helpers.log(ctx, () => `文件 '${litFilePath}' 已经存在于 '${destServer.hostname}' 上。`);
        continue;
      }

      // It exists in sourceServer.messages, so it's a valid name.
      destServer.messages.push(litFilePath as LiteratureName);
      helpers.log(ctx, () => `文件 '${litFilePath}' 已复制到 '${destServer.hostname}'。`);
      continue;
    }
    return noFailures;
  },
  ls: (ctx, _host, _substring) => {
    const [server] = helpers.getServer(ctx, _host);
    const substring = helpers.string(ctx, "substring", _substring ?? "");
    if (!server) {
      return [];
    }

    const allFilenames = [
      ...server.contracts.map((contract) => contract.fn),
      ...(server instanceof DarknetServer ? server.caches : []),
      ...server.messages,
      ...server.programs,
      ...server.scripts.keys(),
      ...server.textFiles.keys(),
    ];

    if (!substring) return allFilenames.sort();
    return allFilenames.filter((filename) => ("/" + filename).includes(substring)).sort();
  },
  getRecentScripts: (): RecentScript[] => {
    return recentScripts.map((rs) => ({
      timeOfDeath: rs.timeOfDeath,
      ...helpers.createPublicRunningScript(rs.runningScript),
    }));
  },
  ps: (ctx, _host?) => {
    const [server] = helpers.getServer(ctx, _host);
    const processes: ProcessInfo[] = [];
    if (!server) return processes;
    for (const byPid of server.runningScriptMap.values()) {
      for (const script of byPid.values()) {
        processes.push({
          filename: script.filename,
          threads: script.threads,
          args: script.args.slice(),
          pid: script.pid,
          temporary: script.temporary,
        });
      }
    }
    return processes;
  },
  hasRootAccess: (ctx, _host?) => {
    const [server] = helpers.getServer(ctx, _host);
    if (!server) return false;
    return server.hasAdminRights;
  },
  getHostname: (ctx) => ctx.workerScript.hostname,
  getIP: (ctx) => {
    const server = ctx.workerScript.getServer();
    return server.ip;
  },
  getHackingLevel: (ctx) => {
    Player.updateSkillLevels();
    helpers.log(ctx, () => `返回了 ${Player.skills.hacking}`);
    return Player.skills.hacking;
  },
  getHackingMultipliers: () => {
    return {
      chance: Player.mults.hacking_chance,
      speed: Player.mults.hacking_speed,
      money: Player.mults.hacking_money,
      growth: Player.mults.hacking_grow,
    };
  },
  getHacknetMultipliers: () => {
    return {
      production: Player.mults.hacknet_node_money,
      purchaseCost: Player.mults.hacknet_node_purchase_cost,
      ramCost: Player.mults.hacknet_node_ram_cost,
      coreCost: Player.mults.hacknet_node_core_cost,
      levelCost: Player.mults.hacknet_node_level_cost,
    };
  },
  getBitNodeMultipliers: (ctx, _n = Player.bitNodeN, _lvl = Player.activeSourceFileLvl(Player.bitNodeN) + 1) => {
    if (!canAccessBitNodeFeature(5)) {
      throw helpers.errorMessage(ctx, "需要源文件 5 才能运行。");
    }
    const n = helpers.positiveInteger(ctx, "n", _n);
    const lvl = helpers.positiveInteger(ctx, "lvl", _lvl);
    if (!validBitNodes.includes(n)) {
      throw new Error(`无效的 BitNode：${n}。`);
    }

    return Object.assign({}, getBitNodeMultipliers(n, lvl));
  },
  getServer: (ctx, _host?) => {
    const [server, host] = helpers.getServer(ctx, _host);
    if (!server) {
      // If the server is offline, return a dummy object with isOnline = false.
      const isIp = isIPAddress(host);
      const result = {
        sshPortOpen: false,
        ftpPortOpen: false,
        smtpPortOpen: false,
        httpPortOpen: false,
        sqlPortOpen: false,
        organizationName: "",
        ...exampleDarknetServerData,
        hostname: isIp ? "" : host,
        ip: isIp ? host : "",
        isOnline: false,
      };
      setDeprecatedProperties(result, getDarknetPropertiesForDeprecationSupport(result));
      return result satisfies NSInterfaceServer & { isOnline: boolean };
    }
    const result = {
      hostname: server.hostname,
      ip: server.ip,
      sshPortOpen: server.sshPortOpen,
      ftpPortOpen: server.ftpPortOpen,
      smtpPortOpen: server.smtpPortOpen,
      httpPortOpen: server.httpPortOpen,
      sqlPortOpen: server.sqlPortOpen,
      hasAdminRights: server.hasAdminRights,
      cpuCores: server.cpuCores,
      isConnectedTo: server.isConnectedTo,
      ramUsed: server.ramUsed,
      maxRam: server.maxRam,
      organizationName: server.organizationName,
      purchasedByPlayer: server.purchasedByPlayer,
      backdoorInstalled: server.backdoorInstalled,
      baseDifficulty: server.baseDifficulty,
      hackDifficulty: server.hackDifficulty,
      minDifficulty: server.minDifficulty,
      moneyAvailable: server.hostname === "home" ? Player.money : server.moneyAvailable,
      moneyMax: server.moneyMax,
      numOpenPortsRequired: server.numOpenPortsRequired,
      openPortCount: server.openPortCount,
      requiredHackingSkill: server.requiredHackingSkill,
      serverGrowth: server.serverGrowth,
    } satisfies NSInterfaceServer;

    if (server instanceof DarknetServer) {
      const resultWithAdditionalProps = {
        ...result,
        isOnline: true,
      };
      setDeprecatedProperties(resultWithAdditionalProps, getDarknetPropertiesForDeprecationSupport(server));
      return resultWithAdditionalProps satisfies NSInterfaceServer & { isOnline: boolean };
    }
    // Throw if it's an isolated non-dnet server (e.g., pre-TOR darkweb, pre-TRP WD).
    if (server.serversOnNetwork.length === 0) {
      throw helpers.errorMessage(ctx, `服务器 ${host} 不存在。`);
    }
    return result;
  },
  getServerMoneyAvailable: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    if (server.hostname == "home") {
      // Return player's money
      helpers.log(ctx, () => `返回了玩家的金钱：${formatMoney(Player.money)}`);
      return Player.money;
    }
    helpers.log(ctx, () => `返回了 '${server.hostname}' 的 ${formatMoney(server.moneyAvailable)}`);
    return server.moneyAvailable;
  },
  getServerSecurityLevel: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    helpers.log(ctx, () => `返回了 '${server.hostname}' 的安全等级 ${formatSecurity(server.hackDifficulty)}`);
    return server.hackDifficulty;
  },
  getServerBaseSecurityLevel: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    helpers.log(ctx, () => `返回了 '${server.hostname}' 的基础安全等级 ${formatSecurity(server.baseDifficulty)}`);
    return server.baseDifficulty;
  },
  getServerMinSecurityLevel: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    helpers.log(ctx, () => `返回了 ${server.hostname} 的最低安全等级 ${formatSecurity(server.minDifficulty)}`);
    return server.minDifficulty;
  },
  getServerRequiredHackingLevel: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    helpers.log(ctx, () => `返回了 '${server.hostname}' 所需的黑客等级 ${formatNumberNoSuffix(server.requiredHackingSkill, 0)}`);
    return server.requiredHackingSkill;
  },
  getServerMaxMoney: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    helpers.log(ctx, () => `返回了 '${server.hostname}' 的最大金钱 ${formatMoney(server.moneyMax)}`);
    return server.moneyMax;
  },
  getServerGrowth: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    helpers.log(ctx, () => `返回了 '${server.hostname}' 的服务器成长值 ${server.serverGrowth}`);
    return server.serverGrowth;
  },
  getServerNumPortsRequired: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);
    helpers.log(ctx, () => `返回了 '${server.hostname}' 所需的端口数 ${server.numOpenPortsRequired}`);
    return server.numOpenPortsRequired;
  },
  getServerMaxRam: (ctx, _host?) => {
    const [server] = helpers.getServer(ctx, _host);
    if (!server) return 0;
    helpers.log(ctx, () => `返回了最大 RAM ${formatRam(server.maxRam)}`);
    return server.maxRam;
  },
  getServerUsedRam: (ctx, _host?) => {
    const [server] = helpers.getServer(ctx, _host);
    if (!server) return 0;
    helpers.log(ctx, () => `返回了已用 RAM ${formatRam(server.ramUsed)}`);
    return server.ramUsed;
  },
  dnsLookup: (ctx, _host?) => {
    const [server, host] = helpers.getServer(ctx, _host);
    if (!server) return "";
    return isIPAddress(host) ? server.hostname : server.ip;
  },
  serverExists: (ctx, _host) => {
    const host = helpers.string(ctx, "host", _host);
    const server = GetServer(host);
    return server !== null && (server.serversOnNetwork.length > 0 || server instanceof DarknetServer);
  },
  fileExists: (ctx, _filename, _host?) => {
    const filename = helpers.string(ctx, "filename", _filename);
    const [server] = helpers.getServer(ctx, _host);
    if (!server) return false;
    const path = resolveFilePath(filename, ctx.workerScript.name);
    if (!path) return false;
    if (hasScriptExtension(path)) return server.scripts.has(path);
    if (hasTextExtension(path)) return server.textFiles.has(path);
    if (path.endsWith(".lit") || path.endsWith(".msg"))
      return server.messages.includes(path as LiteratureName | MessageFilename);
    if (hasContractExtension(path)) return !!server.contracts.find(({ fn }) => fn === path);
    const lowerPath = path.toLowerCase();
    return server.programs.map((programName) => programName.toLowerCase()).includes(lowerPath);
  },
  isRunning: (ctx, fn, host?, ...scriptArgs) => {
    const ident = helpers.scriptIdentifier(ctx, fn, host, scriptArgs);
    return helpers.getRunningScript(ctx, ident) !== null;
  },
  writePort: (ctx, _portNumber, data) => {
    deprecationWarning("ns.writePort", "请改用 ns.port.write。");
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- This API intentionally returns any.
    return ns.port.write(ctx, _portNumber, data);
  },
  write: (ctx, _filename, _data, _mode) => {
    const filepath = helpers.filePath(ctx, "filename", _filename);
    const data = helpers.string(ctx, "data", _data ?? "");
    const mode = helpers.string(ctx, "mode", _mode ?? "a");

    const server = ctx.workerScript.getServer();

    if (hasScriptExtension(filepath)) {
      if (mode === "w") {
        server.writeToScriptFile(filepath, data);
        return;
      }
      const existingScript = server.scripts.get(filepath);
      const existingCode = existingScript ? existingScript.code : "";
      server.writeToScriptFile(filepath, existingCode + data);
      return;
    }
    if (!hasTextExtension(filepath)) {
      throw helpers.errorMessage(ctx, `文件路径应为文本文件或脚本。${filepath} 无效。`);
    }
    if (mode === "w") {
      server.writeToTextFile(filepath, data);
      return;
    }
    const existingTextFile = server.textFiles.get(filepath);
    const existingText = existingTextFile?.text ?? "";
    server.writeToTextFile(filepath, mode === "w" ? data : existingText + data);
  },
  tryWritePort: (ctx, _portNumber, data) => {
    deprecationWarning("ns.tryWritePort", "请改用 ns.port.tryWrite。");
    return ns.port.tryWrite(ctx, _portNumber, data);
  },
  nextPortWrite: (ctx, _portNumber) => {
    deprecationWarning("ns.nextPortWrite", "请改用 ns.port.nextWrite。");
    return ns.port.nextWrite(ctx, _portNumber);
  },
  readPort: (ctx, _portNumber) => {
    deprecationWarning("ns.readPort", "请改用 ns.port.read。");
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- This API intentionally returns any.
    return ns.port.read(ctx, _portNumber);
  },
  read: (ctx, _filename) => {
    const path = helpers.filePath(ctx, "filename", _filename);
    const server = ctx.workerScript.getServer();
    const isLiterature = path.endsWith(".lit");
    const isMessage = path.endsWith(".msg");
    if (isLiterature || isMessage) {
      if (!server.messages.includes(path as LiteratureName | MessageFilename)) {
        helpers.log(ctx, () => `${server.hostname} 上不存在 ${path}。`);
        return "";
      }
      return isLiterature
        ? renderToStaticMarkup(Literatures[path as LiteratureName].text)
        : Messages[path as MessageFilename].msg;
    }

    if (!hasScriptExtension(path) && !hasTextExtension(path)) {
      helpers.log(ctx, () => `${server.hostname} 上不存在 ${path}。`);
      return "";
    }
    return server.getContentFile(path)?.content ?? "";
  },
  getFileMetadata: (ctx, _filename, _host?) => {
    const path = helpers.filePath(ctx, "filename", _filename);
    if (!hasScriptExtension(path) && !hasTextExtension(path)) {
      throw new Error(`无效路径：${_filename}。它必须是文本文件或脚本。`);
    }
    const [server] = helpers.getServer(ctx, _host);
    const contentFile = server?.getContentFile(path);
    if (!contentFile) {
      return null;
    }
    return contentFile.metadata.plain();
  },
  peek: (ctx, _portNumber) => {
    deprecationWarning("ns.peek", "请改用 ns.port.peek。");
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- This API intentionally returns any.
    return ns.port.peek(ctx, _portNumber);
  },
  clear: (ctx, _file) => {
    const path = helpers.filePath(ctx, "file", _file);
    if (!hasScriptExtension(path) && !hasTextExtension(path)) {
      throw helpers.errorMessage(ctx, `无效的文件路径或扩展名：${_file}`);
    }
    const server = ctx.workerScript.getServer();
    const file = server.getContentFile(path);
    if (!file) throw helpers.errorMessage(ctx, `${server.hostname} 上不存在 ${path}`);
    // The content setter handles invalidating script modules where applicable.
    file.content = "";
  },
  clearPort: (ctx, _portNumber) => {
    deprecationWarning("ns.clearPort", "请改用 ns.port.clear。");
    return ns.port.clear(ctx, _portNumber);
  },
  getPortHandle: (ctx, _portNumber) => {
    deprecationWarning("ns.getPortHandle", "请改用 ns.port.getHandle。");
    return ns.port.getHandle(ctx, _portNumber);
  },
  rm: (ctx, _fn, _host?) => {
    const filepath = helpers.filePath(ctx, "fn", _fn);
    const [s] = helpers.getServer(ctx, _host);
    if (!s) return false;
    if (!filepath) {
      helpers.log(ctx, () => `解析文件路径 ${filepath} 时出错`);
      return false;
    }

    const status = s.removeFile(filepath);
    if (!status.res) {
      helpers.log(ctx, () => status.msg + "");
    }

    return status.res;
  },
  scriptRunning: (ctx, _scriptname, _host?) => {
    const scriptname = helpers.scriptPath(ctx, "scriptname", _scriptname);
    const [server] = helpers.getServer(ctx, _host);
    if (!server) return false;
    return server.isRunning(scriptname);
  },
  scriptKill: (ctx, _scriptname, _host?) => {
    const path = helpers.scriptPath(ctx, "scriptname", _scriptname);
    const [server] = helpers.getServer(ctx, _host);
    if (!server) return false;
    let suc = false;

    const pattern = matchScriptPathExact(escapeRegExp(path));
    for (const [key, byPid] of server.runningScriptMap) {
      if (!pattern.test(key)) continue;
      suc = true;
      for (const pid of byPid.keys()) {
        killWorkerScriptByPid(pid, ctx.workerScript);
      }
    }
    return suc;
  },
  getScriptName: (ctx) => ctx.workerScript.name,
  getScriptRam: (ctx, _scriptname, _host?) => {
    const path = helpers.scriptPath(ctx, "scriptname", _scriptname);
    const [server, host] = helpers.getServer(ctx, _host);
    if (!server) return 0;
    const script = server.scripts.get(path);
    if (!script) return 0;
    const ramUsage = script.getRamUsage(server.scripts);
    if (!ramUsage) {
      helpers.log(ctx, () => `无法计算 ${host} 上 ${path} 的 RAM 用量。`);
      return 0;
    }
    return ramUsage;
  },
  getRunningScript: (ctx, fn, host?, ...args) => {
    const ident = helpers.scriptIdentifier(ctx, fn, host, args);
    const runningScript = helpers.getRunningScript(ctx, ident);
    if (runningScript === null) return null;
    // Need to look this up again, because we only have ident-based lookup
    // for RunningScript.
    const ws = workerScripts.get(runningScript.pid);
    // We don't check for null, since it's fine to pass null as the 2nd arg.
    return helpers.createPublicRunningScript(runningScript, ws);
  },
  ramOverride: (ctx, _ram) => {
    const newRam = roundToTwo(helpers.number(ctx, "ram", _ram || 0));
    const rs = ctx.workerScript.scriptRef;
    const server = ctx.workerScript.getServer();
    if (newRam < roundToTwo(ctx.workerScript.dynamicRamUsage)) {
      // Impossibly small, return immediately.
      return rs.ramUsage;
    }
    const newServerRamUsed = roundToTwo(server.ramUsed + (newRam - rs.ramUsage) * rs.threads);
    if (newServerRamUsed > server.maxRam) {
      // Can't allocate more RAM.
      return rs.ramUsage;
    }
    if (newServerRamUsed <= 0) {
      throw helpers.errorMessage(
        ctx,
        `游戏错误：根据新上限 ${_ram} 计算出了不可能的新服务器已用 RAM ${newServerRamUsed}`,
      );
    }
    server.updateRamUsed(newServerRamUsed);
    rs.ramUsage = newRam;
    return rs.ramUsage;
  },
  getHackTime: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);

    return calculateHackingTime(server, Player) * 1000;
  },
  getGrowTime: (ctx, _host?) => {
    const server = helpers.getNormalServer(ctx, _host);

    return calculateGrowTime(server, Player) * 1000;
  },
  getWeakenTime: (ctx, _host) => {
    const server = helpers.getNormalServer(ctx, _host);

    return calculateWeakenTime(server, Player) * 1000;
  },
  getTotalScriptIncome: () => {
    // First element is total income of all currently running scripts
    let total = 0;
    for (const script of workerScripts.values()) {
      total += script.scriptRef.onlineMoneyMade / script.scriptRef.onlineRunningTime;
    }

    let incomeFromScriptsSinceLastAug = Player.scriptProdSinceLastAug / (Player.playtimeSinceLastAug / 1000);
    if (!Number.isFinite(incomeFromScriptsSinceLastAug)) {
      incomeFromScriptsSinceLastAug = 0;
    }
    return [total, incomeFromScriptsSinceLastAug];
  },
  getScriptIncome: (ctx, fn, host?, ...args) => {
    const ident = helpers.scriptIdentifier(ctx, fn, host, args);
    const runningScript = helpers.getRunningScript(ctx, ident);
    if (runningScript == null) {
      helpers.log(ctx, () => helpers.getCannotFindRunningScriptErrorMessage(ident));
      return -1;
    }
    return runningScript.onlineMoneyMade / runningScript.onlineRunningTime;
  },
  getTotalScriptExpGain: () => {
    let total = 0;
    for (const ws of workerScripts.values()) {
      total += ws.scriptRef.onlineExpGained / ws.scriptRef.onlineRunningTime;
    }
    return total;
  },
  getScriptExpGain: (ctx, fn, host?, ...args) => {
    const ident = helpers.scriptIdentifier(ctx, fn, host, args);
    const runningScript = helpers.getRunningScript(ctx, ident);
    if (runningScript == null) {
      helpers.log(ctx, () => helpers.getCannotFindRunningScriptErrorMessage(ident));
      return -1;
    }
    return runningScript.onlineExpGained / runningScript.onlineRunningTime;
  },
  alert: (ctx, ...args) => {
    if (args.length === 0) {
      throw helpers.errorMessage(ctx, "至少需要 1 个参数。");
    }
    const message = helpers.argsToString(args);
    dialogBoxCreate(message, { html: true, canBeDismissedEasily: true });
  },
  toast: (ctx, _message, _variant = ToastVariant.SUCCESS, _duration = 2000) => {
    const message = helpers.string(ctx, "message", _message);
    const variant = getEnumHelper("ToastVariant").nsGetMember(ctx, _variant);
    const duration = _duration === null ? null : helpers.number(ctx, "duration", _duration);
    SnackbarEvents.emit(message, variant as ToastVariant, duration);
  },
  prompt: (ctx, _txt, _options) => {
    const options: { type?: string; choices?: string[] } = {};
    _options ??= options;
    const txt = helpers.string(ctx, "txt", _txt);
    assert(_options, assertObject, (type) =>
      helpers.errorMessage(ctx, `options 的类型无效：${type}。应为对象。`, "TYPE"),
    );
    if (_options.type !== undefined) {
      assert(_options.type, assertString, (type) =>
        helpers.errorMessage(ctx, `options.type 的类型无效：${type}。应为字符串。`, "TYPE"),
      );
      options.type = _options.type;
      const validTypes = ["boolean", "text", "select"];
      if (!validTypes.includes(options.type)) {
        throw helpers.errorMessage(
          ctx,
          `options.type 的值无效：${options.type}。必须是 ${validTypes.join(", ")} 之一。`,
        );
      }
      if (options.type === "select") {
        assert(_options.choices, assertArray, (type) =>
          helpers.errorMessage(
            ctx,
            `options.choices 的类型无效：${type}。如果 options.type 为 "select"，options.choices 必须是数组。`,
            "TYPE",
          ),
        );
        options.choices = _options.choices.map((choice, i) => helpers.string(ctx, `options.choices[${i}]`, choice));
      }
    }
    return new Promise(function (resolve) {
      PromptEvent.emit({
        txt: txt,
        options,
        resolve: resolve,
      });
    });
  },
  wget: async (ctx, _url, _target, _host?) => {
    const url = helpers.string(ctx, "url", _url);
    const target = helpers.filePath(ctx, "target", _target);
    const [server, host] = helpers.getServer(ctx, _host);
    if (!target || (!hasTextExtension(target) && !hasScriptExtension(target))) {
      helpers.log(ctx, () => `无效的目标文件：'${target}'。必须是脚本或文本文件。`);
      return false;
    }
    if (!server) {
      return false;
    }
    let response: Response;
    try {
      response = await fetch(url);
    } catch (error) {
      /**
       * Properties in error are not enumerable, so JSON.stringify(error) returns "{}". We need to explicitly specify
       * the properties in the "replacer" parameter of JSON.stringify. We can do it by using Object.getOwnPropertyNames.
       *
       * Ref:
       * - https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify
       * - https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/getOwnPropertyNames
       * - https://stackoverflow.com/q/18391212
       */
      helpers.log(ctx, () => JSON.stringify(error, Object.getOwnPropertyNames(error)));
      return false;
    }
    if (response.status !== 200) {
      helpers.log(ctx, () => `wget 失败。HTTP 状态码：${response.status}。`);
      return false;
    }
    const writeResult = server.writeToContentFile(target, await response.text());
    if (writeResult.overwritten) {
      helpers.log(ctx, () => `成功获取内容并覆盖了 '${host}' 上的 '${target}'`);
    } else {
      helpers.log(ctx, () => `成功将内容获取到 '${host}' 上的新文件 '${target}'`);
    }
    return true;
  },
  getFavorToDonate: () => {
    return Math.floor(CONSTANTS.BaseFavorToDonate * currentNodeMults.FavorToDonateToFaction);
  },
  getPlayer: () => {
    const data = {
      // Person
      hp: { ...Player.hp },
      skills: { ...Player.skills },
      exp: { ...Player.exp },
      mults: { ...Player.mults },
      city: Player.city,
      // Player-specific
      numPeopleKilled: Player.numPeopleKilled,
      money: Player.money,
      location: Player.location,
      totalPlaytime: Player.totalPlaytime,
      jobs: { ...Player.jobs },
      factions: Player.factions.slice(),
      entropy: Player.entropy,
      karma: Player.karma,
    };
    return data;
  },
  getMoneySources: () => ({
    sinceInstall: Object.assign({}, Player.moneySourceA),
    sinceStart: Object.assign({}, Player.moneySourceB),
  }),
  atExit: (ctx, callback, _id) => {
    const id = _id ? helpers.string(ctx, "id", _id) : "default";
    assertFunctionWithNSContext(ctx, "callback", callback);
    (ctx.workerScript.atExit ??= new Map()).set(id, callback);
  },
  mv: (ctx, _host, _source, _destination) => {
    const [server, host] = helpers.getServer(ctx, _host);
    if (!server) {
      return;
    }
    const sourcePath = helpers.filePath(ctx, "source", _source);
    const destinationPath = helpers.filePath(ctx, "destination", _destination);

    if (
      (!hasTextExtension(sourcePath) && !hasScriptExtension(sourcePath)) ||
      (!hasTextExtension(destinationPath) && !hasScriptExtension(destinationPath))
    ) {
      throw helpers.errorMessage(
        ctx,
        `'mv' 只能用于脚本（.js、.jsx、.ts、.tsx）和文本文件（.txt、.json、.css）`,
      );
    }
    if (sourcePath === destinationPath) {
      helpers.log(ctx, () => "警告：未执行任何操作，源路径和目标路径相同。");
      return;
    }
    const sourceContentFile = server.getContentFile(sourcePath);
    if (!sourceContentFile) {
      throw helpers.errorMessage(ctx, `${host} 上不存在源文件 ${sourcePath}`);
    }
    const success = sourceContentFile.deleteFromServer(server);
    if (!success) {
      helpers.log(
        ctx,
        () =>
          `错误：失败。无法从原始位置移除文件 ${sourcePath}。如果 ${sourcePath} 是脚本，请确保在对它使用 'mv' 之前脚本未在运行。`,
      );
      return;
    }
    const { overwritten } = server.writeToContentFile(destinationPath, sourceContentFile.content);
    if (overwritten) {
      helpers.log(ctx, () => `警告：正在覆盖 ${host} 上的文件 ${destinationPath}`);
    }
    helpers.log(ctx, () => `已将 ${host} 上的 ${sourcePath} 移动到 ${destinationPath}`);
  },
  getResetInfo: () => ({
    lastAugReset: Player.lastAugReset,
    lastNodeReset: Player.lastNodeReset,
    currentNode: Player.bitNodeN,
    ownedAugs: new Map(Player.augmentations.map((aug) => [aug.name, aug.level])),
    ownedSF: new Map(
      [...Player.activeSourceFiles].filter(([__, activeLevel]) => {
        return activeLevel > 0;
      }),
    ),
    bitNodeOptions: {
      ...Player.bitNodeOptions,
      sourceFileOverrides: new Map(Player.bitNodeOptions.sourceFileOverrides),
    },
  }),
  getFunctionRamCost: (ctx, _name) => {
    const name = helpers.string(ctx, "name", _name);
    if (name === "baseCost") {
      return RamCostConstants.Base;
    }
    return getRamCost(name.split("."), true);
  },
  tprintRaw: (_, value) => {
    Terminal.printRaw(wrapUserNode(value));
  },
  printRaw: (ctx, value) => {
    ctx.workerScript.print(wrapUserNode(value));
  },
  dynamicImport: async (ctx, value) => {
    const path = helpers.scriptPath(ctx, "path", value);
    const server = ctx.workerScript.getServer();
    const script = server.getContentFile(path);

    if (!script) throw helpers.errorMessage(ctx, `未找到脚本\n路径：${path}`);

    //We validated the path as ScriptFilePath and made sure script is not null
    //Script **must** be a script at this point
    return compile(script as Script, server.scripts);
  },
  flags: (ctx, ...args) => Flags(ctx, false)(...args),
  heart: { break: () => Player.karma },
  ...NetscriptExtra(),
};

// Removed functions
setRemovedFunctions(ns, {
  getServerRam: { version: "2.2.0", replacement: "getServerMaxRam 和 getServerUsedRam" },
  nFormat: {
    version: "3.0.0",
    replacement: "ns.format.number()、ns.format.ram()、ns.format.percent()，或 JS 内置对象/函数",
  },
  getTimeSinceLastAug: {
    version: "3.0.0",
    replacement: "Date.now() - ns.getResetInfo().lastAugReset",
  },
  formatNumber: {
    version: "3.0.0",
    replacement: "ns.format.number()",
  },
  formatRam: {
    version: "3.0.0",
    replacement: "ns.format.ram()",
  },
  formatPercent: {
    version: "3.0.0",
    replacement: "ns.format.percent()",
  },
  tFormat: {
    version: "3.0.0",
    replacement: "ns.format.time()",
  },
  tail: {
    version: "3.0.0",
    replacement: "ns.ui.openTail()",
  },
  moveTail: {
    version: "3.0.0",
    replacement: "ns.ui.moveTail()",
  },
  resizeTail: {
    version: "3.0.0",
    replacement: "ns.ui.resizeTail()",
  },
  closeTail: {
    version: "3.0.0",
    replacement: "ns.ui.closeTail()",
  },
  setTitle: {
    version: "3.0.0",
    replacement: "ns.ui.setTailTitle()",
  },
  getPurchasedServerCost: {
    version: "3.0.0",
    replacement: "ns.cloud.getServerCost()",
  },
  purchaseServer: {
    version: "3.0.0",
    replacement: "ns.cloud.purchaseServer()",
  },
  getPurchasedServerUpgradeCost: {
    version: "3.0.0",
    replacement: "ns.cloud.getServerUpgradeCost()",
  },
  upgradePurchasedServer: {
    version: "3.0.0",
    replacement: "ns.cloud.upgradeServer()",
  },
  renamePurchasedServer: {
    version: "3.0.0",
    replacement: "ns.cloud.renameServer()",
  },
  deleteServer: {
    version: "3.0.0",
    replacement: "ns.cloud.deleteServer()",
  },
  getPurchasedServers: {
    version: "3.0.0",
    replacement: "ns.cloud.getServerNames()",
  },
  getPurchasedServerLimit: {
    version: "3.0.0",
    replacement: "ns.cloud.getServerLimit()",
  },
  getPurchasedServerMaxRam: {
    version: "3.0.0",
    replacement: "ns.cloud.getRamLimit()",
  },
});

export function NetscriptFunctions(ws: WorkerScript): NSFull {
  return NSProxy(ws, ns, [], { args: ws.scriptRef.args.slice(), pid: ws.pid, enums });
}

const possibleLogs = Object.fromEntries(getFunctionNames(ns, "").map((a) => [a, true]));
possibleLogs.ALL = true;

// We reuse this object for *all* scripts that disable all keys, to prevent memory growth.
// Any script that needs a custom set of values will use a fresh object.
const allDisabled = { ALL: true } as const;

/** Provides an array of all function names on a nested object */
function getFunctionNames(obj: object, prefix: string): string[] {
  const functionNames: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    if (key === "args") {
      continue;
    } else if (typeof value === "function") {
      functionNames.push(prefix + key);
    } else if (typeof value === "object") {
      functionNames.push(...getFunctionNames(value as object, `${prefix}${key}.`));
    }
  }
  return functionNames;
}
