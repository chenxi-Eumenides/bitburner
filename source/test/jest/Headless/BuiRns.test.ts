import { ns } from "../../../src/NetscriptFunctions";
import { BUI_RNS_ALLOWED_PATHS, isAllowedBuiRnsPath } from "../../../src/ui/BrowserUi/protocol";

describe("browser UI rns whitelist", () => {
  test("every allowed rns path resolves to an original internal Netscript function", () => {
    const missing: string[] = [];
    for (const full of BUI_RNS_ALLOWED_PATHS) {
      let target: unknown = ns;
      for (const part of full.split(".")) {
        if (target === null || typeof target !== "object") {
          target = undefined;
          break;
        }
        target = (target as Record<string, unknown>)[part];
      }
      if (typeof target !== "function") missing.push(full);
    }
    expect(missing).toEqual([]);
  });

  test("write-capable ns functions stay outside rns", () => {
    for (const blocked of [
      "hack",
      "grow",
      "weaken",
      "killall",
      "write",
      "rm",
      "stock.buyStock",
      "singularity.installAugmentations",
      "dnet.authenticate",
    ]) {
      expect(isAllowedBuiRnsPath(blocked.split("."))).toBe(false);
    }
    expect(isAllowedBuiRnsPath(["run"])).toBe(true);
    expect(isAllowedBuiRnsPath(["exec"])).toBe(true);
    expect(isAllowedBuiRnsPath(["kill"])).toBe(true);
  });
});
