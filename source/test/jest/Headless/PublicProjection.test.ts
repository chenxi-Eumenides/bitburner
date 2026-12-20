import { Player, setPlayer } from "../../../src/Player";
import { PlayerObject } from "../../../src/PersonObjects/Player/PlayerObject";
import {
  deleteStockMarket,
  initStockMarket,
  loadStockMarket,
  StockMarket,
} from "../../../src/StockMarket/StockMarket";
import { projectStockMarketForView } from "../../../src/headless/public/projection";

const STOCK_PUBLIC_KEYS = new Set([
  "b",
  "cap",
  "lastPrice",
  "maxShares",
  "mv",
  "name",
  "otlkMag",
  "playerAvgPx",
  "playerAvgShortPx",
  "playerShares",
  "playerShortShares",
  "price",
  "priceHistory",
  "shareTxForMovement",
  "shareTxUntilMovement",
  "spreadPerc",
  "symbol",
  "totalShares",
]);

interface SerializedStock {
  ctor?: string;
  data?: Record<string, unknown>;
}

function stockEntries(projected: unknown): SerializedStock[] {
  if (!projected || typeof projected !== "object") return [];
  return Object.values(projected as Record<string, unknown>).filter(
    (value): value is SerializedStock =>
      !!value &&
      typeof value === "object" &&
      (value as SerializedStock).ctor === "Stock" &&
      !!(value as SerializedStock).data,
  );
}

describe("public snapshot stock projection", () => {
  beforeEach(() => {
    setPlayer(new PlayerObject());
    deleteStockMarket();
    initStockMarket();
  });

  test("strips hidden fields and neuters forecast data without 4S data", () => {
    Player.has4SData = false;
    const projected = projectStockMarketForView();
    const entries = stockEntries(projected);
    expect(entries.length).toBeGreaterThan(0);
    expect(Object.keys(StockMarket).length).toBeGreaterThan(0);

    for (const entry of entries) {
      const data = entry.data ?? {};
      for (const key of Object.keys(data)) {
        expect(STOCK_PUBLIC_KEYS.has(key)).toBe(true);
      }
      expect(data.b).toBe(false);
      expect(data.mv).toBe(0);
      expect(data.otlkMag).toBe(0);
    }
  });

  test("projected stock market loads through the public loader without hidden fields", () => {
    Player.has4SData = false;
    const projected = projectStockMarketForView();
    expect(() => loadStockMarket(JSON.stringify(projected))).not.toThrow();
    const rehydrated = stockEntries(JSON.parse(JSON.stringify(projected)));
    const stocks = Object.values(StockMarket).filter(
      (value) => value && typeof value === "object" && "symbol" in value,
    );
    expect(rehydrated.length).toBeGreaterThan(0);
    expect(stocks.length).toBeGreaterThan(0);
  });

  test("includes forecast fields once the player owns 4S data", () => {
    Player.has4SData = true;
    const projected = projectStockMarketForView();
    const entries = stockEntries(projected);
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const data = entry.data ?? {};
      for (const key of Object.keys(data)) {
        expect(STOCK_PUBLIC_KEYS.has(key)).toBe(true);
      }
      expect(typeof data.otlkMag).toBe("number");
      expect(typeof data.mv).toBe("number");
    }
    expect(entries.some((entry) => (entry.data?.otlkMag ?? 0) !== 0)).toBe(true);
  });
});
