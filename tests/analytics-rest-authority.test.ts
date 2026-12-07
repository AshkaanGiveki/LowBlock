import { beforeEach, describe, expect, it, vi } from "vitest";
const { db, recover } = vi.hoisted(() => ({ db: vi.fn(), recover: vi.fn() }));
vi.mock("@/lib/db/mongo", () => ({ getDb: db }));
vi.mock("@/lib/auth/session", () => ({ currentUserId: async () => null }));
vi.mock("@/lib/football/sportsapi/lineupFallback", () => ({ fetchLineupsSnapshot: recover, recoverMatchSnapshot: recover }));
import { GET } from "@/app/api/matches/[matchId]/analytics/route";
const match = { provider: "sportsapi", providerMatchId: "123", status: "FINISHED", kickoffAt: new Date(0), homeGoals: 2, awayGoals: 1, homeTeam: { name: "Chelsea" }, awayTeam: { name: "Palace" } };
const context = { params: Promise.resolve({ matchId: "123" }) };
beforeEach(() => { recover.mockClear(); });
describe("legacy analytics REST authority", () => {
  it("uses the canonical final when the socket archive has an old draw", async () => {
    db.mockResolvedValue({ collection: (name: string) => ({ findOne: async () => name === "matches" ? match : { score: { home: 1, away: 1, status: "HALFTIME" }, incidents: [], stats: [], lineups: null } }) });
    const payload = await (await GET(new Request("http://localhost/api/matches/123/analytics"), context)).json();
    expect(payload.match).toMatchObject({ status: "FINISHED", homeGoals: 2, awayGoals: 1 });
    expect(payload.liveDetails.score).toMatchObject({ status: "FINISHED", home: 2, away: 1 });
    expect(recover).not.toHaveBeenCalled();
  });
  it("does not contact the provider or mutate a fixture when details are missing", async () => {
    db.mockResolvedValue({ collection: (name: string) => ({ findOne: async () => name === "matches" ? match : null }) });
    expect((await GET(new Request("http://localhost/api/matches/123/analytics"), context)).status).toBe(200);
    expect(recover).not.toHaveBeenCalled();
  });
});
