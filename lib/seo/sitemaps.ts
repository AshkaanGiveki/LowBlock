import { getMatches } from "@/lib/football/data";
import { getDb } from "@/lib/db/mongo";
import { LEAGUES } from "@/lib/football/leagues";
import { cleanTeamSlug } from "@/lib/football/teams";
import { matchPublicPath } from "@/lib/football/publicMatch";
import { matchSeoEligibility } from "./eligibility";

export const SITE_URL = "https://lowblock.ir";
export type SitemapEntry = { url: string; lastModified?: Date | string };
const lastGood = new Map<string, SitemapEntry[]>();

const staticPaths = ["", "/football-predictions", "/football-predictions/today", "/football-predictions/tomorrow", "/correct-score-predictions", "/football-prediction-strategy", "/results", "/how-scoring-works", "/telegram-football-predictions", "/bale-football-predictions", "/lowblock", "/lowblock/standings", "/leaderboard", "/help", "/fa", "/en", ...["fa", "en"].flatMap((locale) => ["football-predictions", "how-scoring-works", "telegram-football-predictions", "bale-football-predictions"].map((slug) => `/${locale}/${slug}`))];

export async function entriesForSitemap(name: string): Promise<SitemapEntry[]> {
  if (name === "static") return staticPaths.map((path) => ({ url: `${SITE_URL}${path}` }));
  if (name === "locales-fa") return staticPaths.filter((path) => path === "/fa" || path.startsWith("/fa/")).map((path) => ({ url: `${SITE_URL}${path}` }));
  if (name === "locales-en") return staticPaths.filter((path) => path === "/en" || path.startsWith("/en/")).map((path) => ({ url: `${SITE_URL}${path}` }));
  if (name === "editorial") return ["/correct-score-predictions", "/football-prediction-strategy", "/how-scoring-works", "/help", "/results"].map((path) => ({ url: `${SITE_URL}${path}` }));
  if (name === "leagues") return LEAGUES.map((league) => ({ url: `${SITE_URL}/leagues/${league.code}` }));
  if (name === "matches") {
    let matches: Awaited<ReturnType<typeof getMatches>> = [];
    try { matches = await getMatches({ limit: 500 }); } catch { matches = []; }
    const entries = matches.filter((match) => matchSeoEligibility(match) === "SEO_INDEXABLE").map((match) => ({ url: `${SITE_URL}${matchPublicPath(match)}`, lastModified: match.updatedAt ?? match.kickoffAt }));
    if (entries.length) lastGood.set(name, entries);
    return entries.length ? entries : (lastGood.get(name) ?? []);
  }
  if (name === "matches-results-2026-12") {
    let matches: Awaited<ReturnType<typeof getMatches>> = [];
    try { matches = await getMatches({ limit: 500 }); } catch { matches = []; }
    const entries = matches.filter((match) => matchSeoEligibility(match) === "SEO_INDEXABLE" && ["FINISHED", "FT"].includes(String(match.status).toUpperCase()) && new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt)).startsWith("2026-12")).map((match) => ({ url: `${SITE_URL}${matchPublicPath(match)}`, lastModified: match.updatedAt ?? match.kickoffAt }));
    return entries.length ? entries : (lastGood.get(name) ?? []);
  }
  if (name === "teams") {
    try {
      const db = await getDb();
      const teams = await db.collection<any>("teams").find({}, { projection: { name: 1, sourceName: 1, slug: 1, updatedAt: 1 } }).limit(2000).toArray();
      return teams.filter((team) => team.name || team.sourceName).map((team) => ({ url: `${SITE_URL}/teams/${team.slug || cleanTeamSlug(team.name || team.sourceName)}`, lastModified: team.updatedAt }));
    } catch { return lastGood.get(name) ?? []; }
  }
  return [];
}

export function sitemapXml(entries: SitemapEntry[], includeIndex = false) {
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  if (includeIndex) return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map((entry) => `<sitemap><loc>${escape(entry.url)}</loc></sitemap>`).join("")}</sitemapindex>`;
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map((entry) => `<url><loc>${escape(entry.url)}</loc>${entry.lastModified ? `<lastmod>${new Date(entry.lastModified).toISOString()}</lastmod>` : ""}</url>`).join("")}</urlset>`;
}
