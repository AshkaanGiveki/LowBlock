import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { mockGetDb } = vi.hoisted(() => ({ mockGetDb: vi.fn() }));
vi.mock("@/lib/db/mongo", () => ({ getDb: mockGetDb }));
vi.mock("@/lib/env", () => ({ env: { SPORTSAPI_API_KEY: "test", SPORTSAPI_BASE_URL: "https://example.invalid", SPORTSAPI_DAILY_REQUEST_BUDGET: 60, SPORTSAPI_DAILY_DISCOVERY_CACHE_TTL: 300 } }));
import { getSportsApiDailyFixtures } from "@/lib/football/sportsapi/rest";
let stored: any;
let used: number;
const fetcher = vi.fn();
const page = (number: number, events = [{ id: number }]) => new Response(JSON.stringify({ success: true, page: number, totalPages: 3, events }));
beforeEach(() => {
  stored = null; used = 0; fetcher.mockReset(); vi.stubGlobal("fetch", fetcher);
  mockGetDb.mockResolvedValue({ collection: (name: string) => ({
    findOne: async () => name === "sportsApiDailyFixtures" ? stored : null,
    countDocuments: async () => 0,
    findOneAndUpdate: async () => ({ used: ++used }),
    updateOne: async (_f: any, update: any) => { if (name === "sportsApiDailyFixtures") stored = { ...stored, ...structuredClone(update.$set) }; },
    insertOne: async () => ({}),
  }) });
});
afterEach(() => vi.unstubAllGlobals());
describe("complete REST fixture discovery", () => {
  it("imports all advertised pages beyond the former two-page cap", async () => {
    fetcher.mockResolvedValueOnce(page(1)).mockResolvedValueOnce(page(2)).mockResolvedValueOnce(page(3));
    const response = await getSportsApiDailyFixtures("2026-12-01");
    expect(response.complete).toBe(true); expect(response.events).toHaveLength(3);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("keeps accepted pages and resumes an outage without claiming success", async () => {
    fetcher.mockResolvedValueOnce(page(1)).mockResolvedValueOnce(page(2)).mockRejectedValueOnce(new Error("disconnected"));
    const partial = await getSportsApiDailyFixtures("2026-12-02");
    expect(partial.complete).toBe(false); expect(partial.events).toHaveLength(2);
    fetcher.mockResolvedValueOnce(page(3));
    const recovered = await getSportsApiDailyFixtures("2026-12-02");
    expect(recovered.complete).toBe(true); expect(recovered.events).toHaveLength(3);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it("does not cache provider warm-up partial responses as complete", async () => {
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, partial: true, events: [], totalPages: 3 })));
    expect((await getSportsApiDailyFixtures("2026-12-03")).complete).toBe(false);
    fetcher.mockResolvedValueOnce(page(1)).mockResolvedValueOnce(page(2)).mockResolvedValueOnce(page(3));
    expect((await getSportsApiDailyFixtures("2026-12-03")).complete).toBe(true);
  });
});
