import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/mongo", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/football/providerRegistry", () => ({ getFootballProvider: () => ({ name: "test" }) }));
vi.mock("@/lib/football/fixtureEligibility", () => ({
  WOMENS_FIXTURE_MONGO_EXCLUSIONS: [],
  isSupportedMensFootballFixture: () => true,
}));
vi.mock("@/lib/football/leagues", () => ({ LEAGUES: [{ code: "GB1" }], getLeague: () => ({ code: "GB1" }) }));
vi.mock("@/lib/football/teams", () => ({ cleanTeamSlug: (name: string) => name.toLowerCase() }));

import { getDb } from "@/lib/db/mongo";
import { entriesForSitemap, historicalResultSitemapNames, sitemapXml, sitemapIndexResponse } from "@/lib/seo/sitemaps";

describe("SEO sitemap regression checks", () => {
  it("escapes XML, deduplicates URLs and ignores invalid timestamps", () => {
    const xml = sitemapXml([{ url: "https://lowblock.ir/?a=1&b=2", lastModified: "invalid" }, { url: "https://lowblock.ir/?a=1&b=2", lastModified: "invalid" }]);
    expect(xml).toContain("&amp;");
    expect(xml.match(/<loc>/g)).toHaveLength(1);
    expect(xml).not.toContain("<lastmod>");
  });
  it("includes the matches hub and partitions static pages without overlap", async () => {
    const groups = await Promise.all(["static", "locales-fa", "locales-en", "editorial"].map(entriesForSitemap));
    const urls = groups.flat().map((entry) => entry.url);
    expect(urls).toContain("https://lowblock.ir/matches");
    expect(new Set(urls).size).toBe(urls.length);
  });
  it("advertises only historical months with eligible records", async () => {
    const rows = [{ providerMatchId: "123", leagueCode: "GB1", homeTeam: { name: "A" }, awayTeam: { name: "B" }, kickoffAt: new Date("2026-11-15T12:00:00Z"), rawApiResponse: {}, status: "FT" }];
    vi.mocked(getDb).mockResolvedValueOnce({ collection: () => ({ find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => rows }) }) }) }) } as unknown as Awaited<ReturnType<typeof getDb>>);
    expect(await historicalResultSitemapNames()).toEqual(["matches-results-2026-11-0001.xml.gz"]);
  });
  it("returns retryable 503 when database discovery fails", async () => {
    vi.mocked(getDb).mockRejectedValue(new Error("database unavailable"));
    const response = await sitemapIndexResponse();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    vi.mocked(getDb).mockReset();
  });
});
