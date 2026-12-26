import { describe, expect, it } from "vitest";
import { PRACTICE_LOGS } from "../data/practiceLogs";
import { NORTHERN_HARDWOODS_MARKET } from "../lib/markets";
import { scoreAttempt } from "../lib/feedback";

describe("practice stem 001 worked example", () => {
  it("preserves the audited 16/16/12 quick-cut results for all three log rules", () => {
    const log = { ...PRACTICE_LOGS[0], species: "hard maple" as const };
    const { pricesBySpecies, standardsBySpecies } = NORTHERN_HARDWOODS_MARKET;
    const prices = pricesBySpecies["hard maple"];
    const standards = standardsBySpecies["hard maple"];
    const cuts = [16.5, 33, 45.5];
    const international = scoreAttempt(log, cuts, prices, "international_1_4", standards);
    expect(international.user.totalValue).toBeCloseTo(199.58, 2);
    expect(international.optimized?.totalValue).toBeCloseTo(349.63, 2);
    expect((international.user.totalValue / international.optimized!.totalValue * 100).toFixed(1)).toBe("57.1");
    expect(scoreAttempt(log, cuts, prices, "doyle", standards).user.totalValue).toBeCloseTo(150.93, 2);
    expect(scoreAttempt(log, cuts, prices, "scribner", standards).user.totalValue).toBeCloseTo(181.43, 2);
  });
});
