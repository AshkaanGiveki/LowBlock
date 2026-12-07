import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { mockGetDb, mockScore } = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
  mockScore: vi.fn().mockResolvedValue({ matches: 1 }),
}));
vi.mock("@/lib/db/mongo", () => ({ getDb: mockGetDb }));
vi.mock("@/lib/scoring/scoreEngine", () => ({ runLeaderboardEngine: mockScore }));
import { flushFinishedMatchScoring, queueFinishedMatchScoring } from "@/lib/football/sportsapi/scoringBatch";

describe("durable finished-match scoring batching", () => {
  const rows = new Map<string, any>();
  const leases = {
    bulkWrite: vi.fn().mockResolvedValue({}),
    updateOne: vi.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }),
    findOneAndUpdate: vi.fn(),
  };
  const queue = {
    updateOne: async (filter: any, update: any) => { rows.set(filter._id, { _id: filter._id, ...update.$set }); },
    find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [...rows.values()] }) }) }),
    deleteMany: async (filter: any) => { for (const row of filter.$or) if (rows.get(row._id)?.revision === row.revision) rows.delete(row._id); },
  };
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00.000Z") });
    rows.clear();
    mockGetDb.mockReset();
    mockScore.mockClear();
    leases.findOneAndUpdate.mockReset();
    mockGetDb.mockResolvedValue({ collection: (name: string) => name === "liveFinishedScoringQueue" ? queue : leases });
  });
  afterEach(() => vi.useRealTimers());
  it("retries a durable batch when another worker owns the lease", async () => {
    leases.findOneAndUpdate.mockResolvedValueOnce(null)
      .mockImplementationOnce(async (_filter: unknown, update: any) => ({ owner: update.$set.owner }));
    await queueFinishedMatchScoring("101");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mockScore).not.toHaveBeenCalled();
    expect(rows.has("101")).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mockScore).toHaveBeenCalledWith({ recentOnly: true, matchIds: ["101"] });
    expect(rows.size).toBe(0);
  });
  it("keeps a corrected result queued during an in-progress scoring run", async () => {
    let finish!: () => void;
    mockScore.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    leases.findOneAndUpdate.mockImplementation(async (_filter: unknown, update: any) => ({ owner: update.$set.owner }));
    await queueFinishedMatchScoring("101");
    const first = flushFinishedMatchScoring();
    await vi.advanceTimersByTimeAsync(0);
    await queueFinishedMatchScoring("101");
    finish();
    await first;
    expect(rows.has("101")).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mockScore).toHaveBeenCalledTimes(2);
    expect(rows.size).toBe(0);
  });
  it("does not rebuild any leaderboard when the durable queue is empty", async () => {
    leases.findOneAndUpdate.mockImplementation(async (_filter: unknown, update: any) => ({ owner: update.$set.owner }));
    await flushFinishedMatchScoring();
    expect(mockScore).not.toHaveBeenCalled();
  });
});
