import { describe, expect, it } from "vitest";
import { sitemapXml } from "@/lib/seo/sitemaps";
import { matchPublicPath } from "@/lib/football/publicMatch";

describe("SEO URL and sitemap primitives", () => {
  it("creates a readable public match URL with the internal ID", () => {
    expect(matchPublicPath({ publicMatchId: 12345, providerMatchId: "provider-1", homeTeam: { name: "Arsenal" }, awayTeam: { name: "Liverpool" }, kickoffAt: "2026-12-12T18:00:00Z" })).toMatch(/\/matches\/arsenal-vs-liverpool-2026-12-12-12345$/);
  });

  it("emits a sitemap index without query URLs", () => {
    const xml = sitemapXml([{ url: "https://lowblock.ir/sitemaps/core" }, { url: "https://lowblock.ir/sitemaps/matches" }], true);
    expect(xml).toContain("<sitemapindex");
    expect(xml).toContain("<loc>https://lowblock.ir/sitemaps/core</loc>");
    expect(xml).not.toMatch(/<loc>[^<]*\?/);
  });
});
