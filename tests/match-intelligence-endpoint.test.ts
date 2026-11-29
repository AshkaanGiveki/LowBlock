import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetDb, mockReadCachedLive } = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
  mockReadCachedLive: vi.fn(),
}));
vi.mock("@/lib/db/mongo", () => ({ getDb: mockGetDb }));
vi.mock("@/lib/football/intelligence/liveCache", () => ({
  readCachedLiveMatch: mockReadCachedLive,
}));
import { readMatchIntelligence as GET } from "@/lib/football/intelligence/read";

const match = {
  provider: "sportsapi",
  providerMatchId: "777",
  status: "LIVE",
  kickoffAt: "2026-11-15T12:00:00.000Z",
  homeTeam: { id: 1, name: "Home" },
  awayTeam: { id: 2, name: "Away" },
  homeGoals: 1,
  awayGoals: 0,
};
function request(etag?: string) {
  return new Request("http://localhost/api/matches/777/intelligence", {
    headers: etag ? { "If-None-Match": etag } : {},
  });
}
const params = { params: Promise.resolve({ matchId: "777" }) };

describe("quota-free Match Intelligence reader", () => {
  let calls: string[];
  beforeEach(() => {
    calls = [];
    mockGetDb.mockReset();
    mockReadCachedLive.mockReset();
    mockReadCachedLive.mockResolvedValue({
      provider: "sportsapi",
      score: { home: 1, away: 0, status: "LIVE", elapsed: 35 },
      stats: [], incidents: [], lineups: null,
      updatedAt: "2026-11-15T12:30:00Z",
    });
    mockGetDb.mockResolvedValue({
      collection: (name: string) => ({
        find: () => ({ limit: () => ({ toArray: async () => name === "footballMatchIntelligence" ? [{ matchId: "777", provider: "sportsapi", local: { form: { home: [{ result: "W" }], away: [] }, h2h: [] } }] : [] }) }),
        findOne: async () => {
          calls.push(name);
          if (name === "matches") return match;
          return null;
        },
      }),
    });
  });

  it("reads cached football snapshots without querying matchDetails or contacting SportsAPI", async () => {
    const response = await GET(request(), params);
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.live.score.home).toBe(1);
    expect(data.availability.form).toBe(true);
    expect(data.availability.standings).toBe(false);
    expect(calls).not.toContain("matchDetails");
    expect(response.headers.get("etag")).toMatch(/^"[a-f0-9]{64}"$/);
  });

  it("returns 304 for an unchanged cached match", async () => {
    const first = await GET(request(), params);
    const etag = first.headers.get("etag")!;
    const second = await GET(request(etag), params);
    expect(second.status).toBe(304);
    expect(await second.text()).toBe("");
  });

  it("never attaches a SportsAPI snapshot to an API-Football ID collision", async () => {
    mockGetDb.mockResolvedValue({
      collection: (name: string) => ({
        findOne: async () => name === "matches" ? { ...match, provider: "football-api" } : null,
        find: () => ({ limit: () => ({ toArray: async () => [{ provider: "sportsapi", local: { form: { home: [{ result: "W" }], away: [] } } }] }) }),
      }),
    });
    const response = await GET(request(), params);
    const payload = await response.json();
    expect(payload.live).toBeNull();
    expect(payload.historical).toBeNull();
  });
  it("uses the explicitly requested provider in the canonical fixture lookup", async () => {
    const findOne = vi.fn().mockResolvedValue(match);
    mockGetDb.mockResolvedValue({
      collection: (name: string) => ({
        findOne,
        find: () => ({ limit: () => ({ toArray: async () => [] }) }),
      }),
    });
    const response = await GET(new Request("http://localhost/api/matches/777/intelligence?provider=sportsapi"), params);
    expect(response.status).toBe(200);
    expect(findOne.mock.calls[0][0]).toMatchObject({ provider: "sportsapi", providerMatchId: "777" });
  });

  it("rejects unrecognized providers before reading the database", async () => {
    const response = await GET(new Request("http://localhost/api/matches/777/intelligence?provider=other"), params);
    expect(response.status).toBe(400);
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it("does not allow a stale live cache to override a canonical final result", async () => {
    mockGetDb.mockResolvedValue({
      collection: (name: string) => ({
        findOne: async () => name === "matches" ? { ...match, status: "FINISHED", homeGoals: 3, awayGoals: 2 } : null,
        find: () => ({ limit: () => ({ toArray: async () => [] }) }),
      }),
    });
    const response = await GET(request(), params);
    const payload = await response.json();
    expect(payload.live.score).toMatchObject({ home: 3, away: 2, status: "FINISHED" });
  });

});
