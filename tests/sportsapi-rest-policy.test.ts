import { expect, it, vi } from "vitest";
import { fetchSportsApi } from "@/lib/football/sportsapi/rest";

it("rejects match polling, socket detail fallbacks and metadata before any REST request", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  try {
    for (const path of [
      "/api/match/123", "/api/match/123/lineups", "/api/match/123/incidents",
      "/api/match/123/statistics", "/api/tournament/7/season/1/standings",
      "/tournaments/7/seasons",
    ]) {
      expect(await fetchSportsApi(path, {}, "detail-recovery")).toMatchObject({
        success: false, error: { code: 403 },
      });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    fetchSpy.mockRestore();
  }
});
