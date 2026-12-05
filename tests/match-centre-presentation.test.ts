import { describe, expect, it } from "vitest";
import { comparisonShares, formationRows, eventMinute, matchPhase } from "@/lib/football/intelligence/presentation";
import { matchStatLabel } from "@/lib/football/intelligence/stat-labels";
describe("match centre presentation", () => {
  it("keeps missing and noncomparable statistics out of visual ratios", () => {
    expect(comparisonShares(null, 4)).toBeNull();
    expect(comparisonShares("–", 4)).toBeNull();
    expect(comparisonShares("4/8", 5)).toBeNull();
    expect(comparisonShares(0, 0)).toBeNull();
    expect(comparisonShares("55%", "45%")?.[0]).toBeCloseTo(55);
    expect(comparisonShares(0, 5)).toEqual([0, 100]);
  });
  it("localizes provider group labels, display labels and statistic keys", () => {
    expect(matchStatLabel("Match overview", "fa")).toBe("نمای کلی بازی");
    expect(matchStatLabel("Expected goals (xG)", "fa")).toBe("گل‌های مورد انتظار");
    expect(matchStatLabel("bigChanceCreated", "fa")).toBe("موقعیت‌های بزرگ ساخته‌شده");
    expect(matchStatLabel("Ball Possession", "en")).toBe("Ball Possession");
    expect(matchStatLabel("Unknown stat", "fa")).toBe("Unknown stat");
  });
  it("does not invent formations or place incomplete player lists on a pitch", () => {
    expect(formationRows(undefined, 11)).toBeNull();
    expect(formationRows("4-3-3", 10)).toBeNull();
    expect(formationRows("4-3-3", 11)).toEqual([1,4,3,3]);
    expect(formationRows("4-4-4", 11)).toBeNull();
  });
  it("distinguishes live, final and cancelled matches and preserves added time", () => {
    expect(matchPhase("HT")).toBe("live");
    expect(matchPhase("CANCELLED")).toBe("other");
    expect(matchPhase("FT")).toBe("finished");
    expect(eventMinute({time:45,addedTime:3})).toBe("45+3′");
    expect(eventMinute({})).toBeNull();
  });
});
