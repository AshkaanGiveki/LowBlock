import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetDb, mockCacheWrite, mockScoring } = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
  mockCacheWrite: vi.fn().mockResolvedValue(undefined),
  mockScoring: vi.fn(),
}));
vi.mock("@/lib/db/mongo", () => ({ getDb: mockGetDb }));
vi.mock("@/lib/football/intelligence/liveCache", () => ({ writeCachedLiveMatch: mockCacheWrite }));
vi.mock("@/lib/football/sportsapi/scoringBatch", () => ({ queueFinishedMatchScoring: mockScoring }));

import { getMatchMonitorService } from "@/lib/football/sportsapi/matchMonitor";

describe("WebSocket snapshot persistence", () => {
  const persisted: Array<any> = [];
  const canonicalWrites:Array<any>=[];

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00.000Z") });
    persisted.length = 0;
    canonicalWrites.length=0;
    mockGetDb.mockReset();
    mockCacheWrite.mockClear();
    mockScoring.mockClear();
    mockGetDb.mockResolvedValue({
      collection: (name: string) => ({
        findOne: async () => name === "matches" ? {status:"LIVE",homeGoals:1,awayGoals:0} : persisted.at(-1) ?? null,
        updateOne: async (_filter: unknown, update: any) => {
          if (name === "matchDetails") persisted.push(structuredClone(update.$set));
          if(name==="matches")canonicalWrites.push(structuredClone(update.$set));
          return { matchedCount: 1, modifiedCount: 1 };
        },
      }),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("flushes the final score after a throttled update even without another WebSocket event", async () => {
    const monitor = getMatchMonitorService();
    const id = "994401";
    monitor.handleWsMessage(`match:${id}`, {
      data: { status: { type: "inprogress" }, homeScore: { current: 1 }, awayScore: { current: 0 } },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(persisted.at(-1)?.score?.home).toBe(1);
    expect(persisted.at(-1)?.score?.status).toBe("LIVE");

    await vi.advanceTimersByTimeAsync(1_000);
    monitor.handleWsMessage(`match:${id}`, {
      data: { status: { type: "finished" }, homeScore: { current: 2 }, awayScore: { current: 1 } },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(persisted.at(-1)?.score?.status).toBe("LIVE");

    await vi.advanceTimersByTimeAsync(4_100);
    expect(persisted.at(-1)?.score).toMatchObject({
      home: 2, away: 1, status: "FINISHED",
    });
    expect(mockScoring).not.toHaveBeenCalled();
    expect(canonicalWrites).toHaveLength(0);
  });
  it("does not let a later lineup-only frame rewrite a final score",async()=>{
    const monitor=getMatchMonitorService();
    const id="994402";
    monitor.handleWsMessage("match:"+id,{data:{status:{type:"finished"},homeScore:{current:2},awayScore:{current:1}}});
    await vi.advanceTimersByTimeAsync(0);
    expect(canonicalWrites).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5100);
    monitor.handleWsMessage("match:"+id+":lineups",{type:"snapshot",data:{confirmed:true,home:{players:[{player:{id:1,name:"A"},substitute:false}]},away:{players:[{player:{id:2,name:"B"},substitute:false}]}}});
    await vi.advanceTimersByTimeAsync(0);
    expect(canonicalWrites).toHaveLength(0);
    expect(persisted.at(-1)?.score).toBeUndefined();
    expect(persisted.findLast(row => row.lineups)?.lineups?.home?.players).toHaveLength(1);
    expect(mockScoring).not.toHaveBeenCalled();
  });

});
