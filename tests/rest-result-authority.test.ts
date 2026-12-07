import { describe, expect, it } from "vitest";
import { publicMatchScore, restResultFingerprint } from "@/lib/football/sportsapi/authority";
const fixture = { status: "LIVE", kickoffAt: new Date(0), homeGoals: 1, awayGoals: 1 };
describe("REST result authority", () => {
  it("keeps a WebSocket final provisional until REST verifies the result", () => {
    expect(publicMatchScore(fixture, { home: 2, away: 1, status: "FINISHED" })).toMatchObject({ status: "LIVE", home: 2, away: 1 });
  });
  it("never lets stale socket scores change a REST-confirmed stoppage-time winner", () => {
    expect(publicMatchScore({ ...fixture, status: "FINISHED", homeGoals: 2 }, { status: "FINISHED", home: 1, away: 1 })).toMatchObject({ status: "FINISHED", home: 2, away: 1 });
  });
  it("accepts legitimate downward REST corrections without taking a maximum score", () => {
    expect(publicMatchScore({ ...fixture, status: "FINISHED", homeGoals: 0 }, { status: "LIVE", home: 2, away: 1 }).home).toBe(0);
    expect(restResultFingerprint({ ...fixture, status: "FINISHED", homeGoals: 0 })).toBe('["FINISHED",0,1]');
  });
  it("requires two valid goals and a finished status before settlement", () => {
    for (const match of [fixture, { ...fixture, status: "FINISHED", homeGoals: null }, { ...fixture, status: "FINISHED", homeGoals: -1 }])
      expect(restResultFingerprint(match)).toBeNull();
  });
});
