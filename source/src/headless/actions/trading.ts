/**
 * Phase-2 server-side action registry: trading / Hacknet / programs.
 * Owned by the trading migration lane.
 *
 * Handlers are thin wrappers around the original game helpers. Client UI
 * helpers pass only JSON-serializable values (node index, stock symbol,
 * numbers, enums, plain option objects); the handler resolves the real game
 * objects (Player.hacknetNodes / AllServers / StockMarket) and executes the
 * original function in the engine process.
 */
import type { ActionHandler } from "./world";
import type { HacknetServerHashUpgrade } from "@nsdefs";
import { OrderType, PositionType } from "@enums";
import { Player } from "@player";

import {
  purchaseHacknet,
  purchaseLevelUpgrade,
  purchaseRamUpgrade,
  purchaseCoreUpgrade,
  purchaseCacheUpgrade,
  purchaseHashUpgrade,
  updateHashManagerCapacity,
} from "../../Hacknet/HacknetHelpers";
import { HacknetNode } from "../../Hacknet/HacknetNode";
import { HacknetServer } from "../../Hacknet/HacknetServer";

import { GetServer } from "../../Server/AllServers";
import { buyStock, sellStock, shortStock, sellShort } from "../../StockMarket/BuyingAndSelling";
import {
  StockMarket,
  SymbolToStockMap,
  cancelOrder,
  initStockMarket,
  isStockMarketInitialized,
  placeOrder,
} from "../../StockMarket/StockMarket";
import { Stock } from "../../StockMarket/Stock";
import { Order } from "../../StockMarket/Order";
import { StockMarketConstants } from "../../StockMarket/data/Constants";
import { getStockMarket4SDataCost, getStockMarket4STixApiCost } from "../../StockMarket/StockMarketCosts";

function requireFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return value;
}

function requireOrderType(value: unknown): OrderType {
  if (typeof value !== "string" || !Object.values(OrderType).includes(value as OrderType)) {
    throw new Error(`Invalid OrderType: ${String(value)}`);
  }
  return value as OrderType;
}

function requirePositionType(value: unknown): PositionType {
  if (typeof value !== "string" || !Object.values(PositionType).includes(value as PositionType)) {
    throw new Error(`Invalid PositionType: ${String(value)}`);
  }
  return value as PositionType;
}

function readSuppressDialog(options: unknown): boolean {
  if (typeof options !== "object" || options === null) return false;
  return (options as { suppressDialog?: unknown }).suppressDialog === true;
}

// ---------------------------------------------------------------------------
// Hacknet
// ---------------------------------------------------------------------------

/** Resolve a Hacknet node/server from its index in Player.hacknetNodes. */
function resolveHacknetNode(index: unknown): HacknetNode | HacknetServer {
  const nodeIndex = requireFiniteNumber(index, "hacknet node index");
  if (!Number.isInteger(nodeIndex) || nodeIndex < 0) {
    throw new Error(`Invalid Hacknet node index: ${String(index)}`);
  }
  const entry: string | HacknetNode | undefined = Player.hacknetNodes[nodeIndex];
  if (entry === undefined) {
    throw new Error(`Invalid Hacknet node index: ${nodeIndex}`);
  }
  if (entry instanceof HacknetNode) {
    return entry;
  }
  if (typeof entry === "string") {
    const server = GetServer(entry);
    if (server instanceof HacknetServer) {
      return server;
    }
  }
  throw new Error(`Invalid Hacknet node at index ${nodeIndex}`);
}

function hacknetPurchaseLevelUpgrade(index: unknown, levels: unknown = 1): boolean {
  return purchaseLevelUpgrade(resolveHacknetNode(index), requireFiniteNumber(levels, "levels"));
}

function hacknetPurchaseRamUpgrade(index: unknown, levels: unknown = 1): boolean {
  return purchaseRamUpgrade(resolveHacknetNode(index), requireFiniteNumber(levels, "levels"));
}

function hacknetPurchaseCoreUpgrade(index: unknown, levels: unknown = 1): boolean {
  return purchaseCoreUpgrade(resolveHacknetNode(index), requireFiniteNumber(levels, "levels"));
}

function hacknetPurchaseCacheUpgrade(index: unknown, levels: unknown = 1): boolean {
  const node = resolveHacknetNode(index);
  if (!(node instanceof HacknetServer)) {
    return false;
  }
  return purchaseCacheUpgrade(node, requireFiniteNumber(levels, "levels"));
}

function hacknetPurchaseHashUpgrade(upgName: unknown, upgTarget: unknown, count: unknown = 1) {
  if (typeof upgName !== "string") {
    throw new Error("hacknet.purchaseHashUpgrade: upgName must be a string");
  }
  if (typeof upgTarget !== "string") {
    throw new Error("hacknet.purchaseHashUpgrade: upgTarget must be a string");
  }
  return purchaseHashUpgrade(
    upgName as HacknetServerHashUpgrade,
    upgTarget,
    requireFiniteNumber(count, "count"),
  );
}

// ---------------------------------------------------------------------------
// Stock Market
// ---------------------------------------------------------------------------

/** Resolve a Stock object from its ticker symbol in the live server market. */
function resolveStock(symbol: unknown): Stock {
  if (typeof symbol !== "string" || symbol.length === 0) {
    throw new Error("Stock symbol must be a non-empty string");
  }
  const mapped = SymbolToStockMap[symbol];
  if (mapped instanceof Stock) {
    return mapped;
  }
  for (const key of Object.keys(StockMarket)) {
    const candidate = StockMarket[key];
    if (candidate instanceof Stock && candidate.symbol === symbol) {
      // Keep the Netscript lookup map in sync if it was not initialized yet.
      SymbolToStockMap[symbol] = candidate;
      return candidate;
    }
  }
  throw new Error(`Unknown stock symbol: ${symbol}`);
}

function stockBuy(symbol: unknown, shares: unknown, options: unknown = {}): boolean {
  return buyStock(resolveStock(symbol), requireFiniteNumber(shares, "shares"), null, {
    suppressDialog: readSuppressDialog(options),
  });
}

function stockSell(symbol: unknown, shares: unknown, options: unknown = {}): boolean {
  return sellStock(resolveStock(symbol), requireFiniteNumber(shares, "shares"), null, {
    suppressDialog: readSuppressDialog(options),
  });
}

function stockShort(symbol: unknown, shares: unknown, options: unknown = {}): boolean {
  return shortStock(resolveStock(symbol), requireFiniteNumber(shares, "shares"), null, {
    suppressDialog: readSuppressDialog(options),
  });
}

function stockSellShort(symbol: unknown, shares: unknown, options: unknown = {}): boolean {
  return sellShort(resolveStock(symbol), requireFiniteNumber(shares, "shares"), null, {
    suppressDialog: readSuppressDialog(options),
  });
}

function stockPlaceOrder(
  symbol: unknown,
  shares: unknown,
  price: unknown,
  type: unknown,
  position: unknown,
): boolean {
  const stock = resolveStock(symbol);
  const shareCount = requireFiniteNumber(shares, "shares");
  const orderPrice = requireFiniteNumber(price, "price");
  const orderType = requireOrderType(type);
  const posType = requirePositionType(position);
  return placeOrder(stock, shareCount, orderPrice, orderType, posType);
}

interface IOrderRef {
  stockSymbol: string;
  orderIndex?: number;
  shares?: number;
  price?: number;
  type?: OrderType;
  pos?: PositionType;
}

function stockCancelOrder(ref: unknown): boolean {
  if (typeof ref !== "object" || ref === null) {
    throw new Error("stock.cancelOrder expects an order reference object");
  }
  const record = ref as Partial<IOrderRef>;
  if (typeof record.stockSymbol !== "string" || record.stockSymbol.length === 0) {
    throw new Error("stock.cancelOrder: stockSymbol must be a non-empty string");
  }
  // Resolve the stock first so unknown symbols fail loudly like other actions.
  resolveStock(record.stockSymbol);
  const shares = requireFiniteNumber(record.shares, "shares");
  const price = requireFiniteNumber(record.price, "price");
  const type = requireOrderType(record.type);
  const pos = requirePositionType(record.pos);
  const stockOrders = StockMarket.Orders?.[record.stockSymbol];
  if (!Array.isArray(stockOrders)) {
    return false;
  }

  const matchesOrder = (order: Order): boolean =>
    order.shares === shares && order.price === price && order.type === type && order.pos === pos;

  let order: Order | undefined;
  if (record.orderIndex !== undefined) {
    const orderIndex = requireFiniteNumber(record.orderIndex, "orderIndex");
    if (!Number.isInteger(orderIndex) || orderIndex < 0) {
      throw new Error(`Invalid order index: ${String(record.orderIndex)}`);
    }
    const candidate = stockOrders[orderIndex];
    if (candidate instanceof Order && matchesOrder(candidate)) {
      order = candidate;
    }
  }
  if (order === undefined) {
    order = stockOrders.find((candidate) => candidate instanceof Order && matchesOrder(candidate));
  }
  if (order === undefined) {
    return false;
  }
  // Original identity-based branch of cancelOrder.
  return cancelOrder({ order });
}

function stockPurchaseWseAccount(): boolean {
  if (Player.hasWseAccount) {
    return false;
  }
  if (!Player.canAfford(StockMarketConstants.WseAccountCost)) {
    return false;
  }
  Player.hasWseAccount = true;
  if (!isStockMarketInitialized()) {
    initStockMarket();
  }
  Player.loseMoney(StockMarketConstants.WseAccountCost, "stock");
  return true;
}

function stockPurchaseTixApiAccess(): boolean {
  if (Player.hasTixApiAccess) {
    return false;
  }
  if (!Player.canAfford(StockMarketConstants.TixApiCost)) {
    return false;
  }
  Player.hasTixApiAccess = true;
  if (!isStockMarketInitialized()) {
    initStockMarket();
  }
  Player.loseMoney(StockMarketConstants.TixApiCost, "stock");
  return true;
}

function stockPurchase4SMarketData(): boolean {
  if (Player.has4SData) {
    return false;
  }
  if (Player.bitNodeOptions.disable4SData) {
    return false;
  }
  if (!Player.hasWseAccount) {
    return false;
  }
  const cost = getStockMarket4SDataCost();
  if (!Player.canAfford(cost)) {
    return false;
  }
  Player.has4SData = true;
  Player.loseMoney(cost, "stock");
  return true;
}

function stockPurchase4SMarketDataTixApi(): boolean {
  if (Player.has4SDataTixApi) {
    return false;
  }
  if (Player.bitNodeOptions.disable4SData) {
    return false;
  }
  if (!Player.hasTixApiAccess) {
    return false;
  }
  const cost = getStockMarket4STixApiCost();
  if (!Player.canAfford(cost)) {
    return false;
  }
  Player.has4SDataTixApi = true;
  Player.loseMoney(cost, "stock");
  return true;
}

export const actions: Record<string, ActionHandler> = {
  "hacknet.purchaseHacknet": () => purchaseHacknet(),
  "hacknet.purchaseLevelUpgrade": (index: unknown, levels: unknown = 1) =>
    hacknetPurchaseLevelUpgrade(index, levels),
  "hacknet.purchaseRamUpgrade": (index: unknown, levels: unknown = 1) =>
    hacknetPurchaseRamUpgrade(index, levels),
  "hacknet.purchaseCoreUpgrade": (index: unknown, levels: unknown = 1) =>
    hacknetPurchaseCoreUpgrade(index, levels),
  "hacknet.purchaseCacheUpgrade": (index: unknown, levels: unknown = 1) =>
    hacknetPurchaseCacheUpgrade(index, levels),
  "hacknet.purchaseHashUpgrade": (upgName: unknown, upgTarget: unknown, count: unknown = 1) =>
    hacknetPurchaseHashUpgrade(upgName, upgTarget, count),
  "hacknet.updateHashManagerCapacity": () => {
    updateHashManagerCapacity();
  },

  "stock.buyStock": stockBuy,
  "stock.sellStock": stockSell,
  "stock.shortStock": stockShort,
  "stock.sellShort": stockSellShort,
  "stock.placeOrder": stockPlaceOrder,
  "stock.cancelOrder": stockCancelOrder,
  "stock.purchaseWseAccount": stockPurchaseWseAccount,
  "stock.purchaseTixApiAccess": stockPurchaseTixApiAccess,
  "stock.purchase4SMarketData": stockPurchase4SMarketData,
  "stock.purchase4SMarketDataTixApi": stockPurchase4SMarketDataTixApi,
};
