/**
 * Browser UI script (.bui) protocol helpers shared by the engine bridge, the
 * game UI host and the sandboxed iframe bootstrap.
 *
 * Keep this module dependency-free: it is imported by both the Node engine
 * bundle and the browser client bundle.
 */

export type BuiArg = string | number | boolean;

export interface BuiOpenPayload {
  hostname: string;
  filename: string;
  args?: BuiArg[];
}

export interface BuiRnsPath {
  path: string[];
  args: unknown[];
}

/** rns methods forwarded to the engine's original Netscript implementations.
 * Read-only methods preserve the original unlock checks, errors and return
 * values. The only write-capable exceptions are the explicit script-control
 * and port methods below. */
export const BUI_RNS_ALLOWED_PATHS: readonly string[] = [
  // Data / state reads
  "getHostname",
  "getIP",
  "getHackingLevel",
  "getHackingMultipliers",
  "getHacknetMultipliers",
  "getBitNodeMultipliers",
  "getServer",
  "getServerMoneyAvailable",
  "getServerSecurityLevel",
  "getServerBaseSecurityLevel",
  "getServerMinSecurityLevel",
  "getServerRequiredHackingLevel",
  "getServerMaxMoney",
  "getServerGrowth",
  "getServerNumPortsRequired",
  "getServerMaxRam",
  "getServerUsedRam",
  "getScriptRam",
  "getScriptName",
  "getRunningScript",
  "getRecentScripts",
  "ps",
  "ls",
  "read",
  "fileExists",
  "getFileMetadata",
  "scan",
  "scriptRunning",
  "getFavorToDonate",
  "getResetInfo",
  "getHackTime",
  "getGrowTime",
  "getWeakenTime",
  "getTotalScriptIncome",
  "getScriptIncome",
  "getTotalScriptExpGain",
  "getScriptExpGain",
  "isLogEnabled",
  "getPlayer",
  "getMoneySources",
  "getFunctionRamCost",
  // Formatting helpers
  "format.number",
  "format.ram",
  "format.percent",
  "format.time",
  "format.money",
  // Cloud reads
  "cloud.getServerCost",
  "cloud.getServerUpgradeCost",
  "cloud.getServerNames",
  "cloud.getServerLimit",
  "cloud.getRamLimit",
  // Stock market reads (original TIX/4S unlock checks apply)
  "stock.getConstants",
  "stock.hasWseAccount",
  "stock.hasTixApiAccess",
  "stock.has4SData",
  "stock.has4SDataTixApi",
  "stock.getSymbols",
  "stock.getPrice",
  "stock.getOrganization",
  "stock.getAskPrice",
  "stock.getBidPrice",
  "stock.getPosition",
  "stock.getMaxShares",
  "stock.getPurchaseCost",
  "stock.getSaleGain",
  "stock.getOrders",
  "stock.getVolatility",
  "stock.getForecast",
  "stock.getBonusTime",
  // Darknet reads (original darknet-access checks apply)
  "dnet.getServerDetails",
  "dnet.isDarknetServer",
  "dnet.getBlockedRam",
  "dnet.getDepth",
  "dnet.getStasisLinkLimit",
  "dnet.getStasisLinkedServers",
  "dnet.getDarknetInstability",
  "dnet.nextMutation",
  "dnet.getServerRequiredCharismaLevel",
  // Singularity reads (original SF4 unlock check applies)
  "singularity.getOwnedAugmentations",
  "singularity.getOwnedSourceFiles",
  "singularity.getAugmentationFactions",
  "singularity.getAugmentationsFromFaction",
  "singularity.getAugmentationPrereq",
  "singularity.getAugmentationBasePrice",
  "singularity.getAugmentationPrice",
  "singularity.getAugmentationRepReq",
  "singularity.getAugmentationStats",
  "singularity.getCurrentServer",
  "singularity.isFocused",
  "singularity.isBusy",
  "singularity.getUpgradeHomeCoresCost",
  "singularity.getUpgradeHomeRamCost",
  "singularity.getCompanyPositions",
  "singularity.getCompanyPositionInfo",
  "singularity.getCompanyRep",
  "singularity.getCompanyFavor",
  "singularity.getCompanyFavorGain",
  "singularity.getFactionInviteRequirements",
  "singularity.getFactionEnemies",
  "singularity.getFactionWorkTypes",
  "singularity.getFactionRep",
  "singularity.getFactionFavor",
  "singularity.getFactionFavorGain",
  "singularity.getHackingLevelRequirementOfProgram",
  "singularity.getCrimeChance",
  "singularity.getCrimeStats",
  "singularity.getDarkwebPrograms",
  "singularity.getDarkwebProgramCost",
  "singularity.getCurrentWork",
  "singularity.hasExportGameBonus",
  "singularity.getUnlockedAchievements",
  // Gang reads
  "gang.inGang",
  "gang.getMemberNames",
  "gang.getGangInformation",
  "gang.getAllGangInformation",
  "gang.getMemberInformation",
  "gang.canRecruitMember",
  "gang.getRecruitsAvailable",
  "gang.respectForNextRecruit",
  "gang.getTaskNames",
  "gang.getTaskStats",
  "gang.getEquipmentNames",
  "gang.getEquipmentCost",
  "gang.getEquipmentType",
  "gang.getEquipmentStats",
  "gang.getAscensionResult",
  "gang.getInstallResult",
  "gang.getChanceToWinClash",
  "gang.getBonusTime",
  // Bladeburner reads
  "bladeburner.inBladeburner",
  "bladeburner.getContractNames",
  "bladeburner.getOperationNames",
  "bladeburner.getBlackOpNames",
  "bladeburner.getNextBlackOp",
  "bladeburner.getBlackOpRank",
  "bladeburner.getGeneralActionNames",
  "bladeburner.getSkillNames",
  "bladeburner.getCurrentAction",
  "bladeburner.getActionTime",
  "bladeburner.getActionCurrentTime",
  "bladeburner.getActionEstimatedSuccessChance",
  "bladeburner.getActionRepGain",
  "bladeburner.getActionRankGain",
  "bladeburner.getActionRankLoss",
  "bladeburner.getActionCountRemaining",
  "bladeburner.getActionMaxLevel",
  "bladeburner.getActionCurrentLevel",
  "bladeburner.getActionAutolevel",
  "bladeburner.getActionSuccesses",
  "bladeburner.getRank",
  "bladeburner.getSkillPoints",
  "bladeburner.getSkillLevel",
  "bladeburner.getSkillUpgradeCost",
  "bladeburner.getTeamSize",
  "bladeburner.getCityEstimatedPopulation",
  "bladeburner.getCityCommunities",
  "bladeburner.getCityChaos",
  "bladeburner.getCity",
  "bladeburner.getStamina",
  "bladeburner.getBonusTime",
  // Sleeve reads (original sleeve-expansion unlock checks apply)
  "sleeve.getNumSleeves",
  "sleeve.getTask",
  "sleeve.getSleeve",
  "sleeve.getSleeveAugmentations",
  "sleeve.getSleevePurchasableAugs",
  "sleeve.getSleeveAugmentationPrice",
  "sleeve.getSleeveAugmentationRepReq",
  "sleeve.getSleeveCost",
  "sleeve.getMemoryUpgradeCost",
  // Hacknet reads
  "hacknet.numNodes",
  "hacknet.maxNumNodes",
  "hacknet.getPurchaseNodeCost",
  "hacknet.getNodeStats",
  "hacknet.getLevelUpgradeCost",
  "hacknet.getRamUpgradeCost",
  "hacknet.getCoreUpgradeCost",
  "hacknet.getCacheUpgradeCost",
  "hacknet.numHashes",
  "hacknet.hashCapacity",
  "hacknet.hashCost",
  "hacknet.getHashUpgrades",
  "hacknet.getHashUpgradeLevel",
  "hacknet.getStudyMult",
  "hacknet.getTrainingMult",
  // Go reads
  "go.getBoardState",
  "go.getMoveHistory",
  "go.getCurrentPlayer",
  "go.getGameState",
  "go.getOpponent",
  "go.analysis.getValidMoves",
  "go.analysis.getChains",
  "go.analysis.getLiberties",
  "go.analysis.getControlledEmptyNodes",
  "go.analysis.getStats",
  // Stanek reads
  "stanek.giftWidth",
  "stanek.giftHeight",
  "stanek.fragmentDefinitions",
  "stanek.activeFragments",
  "stanek.canPlaceFragment",
  // Grafting reads
  "grafting.getAugmentationGraftPrice",
  "grafting.getAugmentationGraftTime",
  "grafting.getGraftableAugmentations",
  // Port communication
  "port.isEmpty",
  "port.isFull",
  "port.peek",
  "port.read",
  "port.write",
  "port.tryWrite",
  "port.nextWrite",
  "port.clear",
  // Explicit script control (same-server run / specified-server exec & kill)
  "run",
  "exec",
  "kill",
] as const;

const BUI_RNS_ALLOWED_SET = new Set(BUI_RNS_ALLOWED_PATHS);

export function isAllowedBuiRnsPath(path: readonly string[]): boolean {
  return path.length > 0 && path.every((part) => typeof part === "string" && part.length > 0) &&
    BUI_RNS_ALLOWED_SET.has(path.join("."));
}

/** Port method paths implemented by polling on the browser host instead of
 * blocking the engine's command queue. */
export const BUI_RNS_CLIENT_POLLED_PATHS: readonly string[] = ["port.nextWrite"];

export function isClientPolledBuiRnsPath(path: readonly string[]): boolean {
  return BUI_RNS_CLIENT_POLLED_PATHS.includes(path.join("."));
}

export interface BuiRnsResult {
  value: unknown;
  logs: string[];
}

export const BUI_FILE_FETCH_PATH = "/api/file";
export const BUI_IFRAME_MAX_MESSAGE_BYTES = 64 * 1024;
export const BUI_MAX_PANELS = 16;
export const BUI_RNS_RATE_LIMIT_PER_SECOND = 120;

export function isBuiArg(value: unknown): value is BuiArg {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
