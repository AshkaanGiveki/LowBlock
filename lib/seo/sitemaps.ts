import type { MatchRecord } from "@/lib/football/data";
import { getDb } from "@/lib/db/mongo";
import { getFootballProvider } from "@/lib/football/providerRegistry";
import { WOMENS_FIXTURE_MONGO_EXCLUSIONS, isSupportedMensFootballFixture } from "@/lib/football/fixtureEligibility";
import { LEAGUES } from "@/lib/football/leagues";
import { cleanTeamSlug } from "@/lib/football/teams";
import { matchPublicPath } from "@/lib/football/publicMatch";
import { matchSeoEligibility } from "./eligibility";

export const SITE_URL = "https://lowblock.ir";
export type SitemapEntry = { url: string; lastModified?: Date | string };
const lastGood = new Map<string, SitemapEntry[]>();

const historicalMonthFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit" });

function historicalMonth(value: Date | string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = historicalMonthFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return year && month ? `${year}-${month}` : null;
}

function historicalQuery() {
  return {
    provider: getFootballProvider().name,
    duplicateOf: { $exists: false },
    rawApiResponse: { $exists: true },
    $nor: [{ leagueCode: "TR_SC", "rawApiResponse.league.id": 207 }, ...WOMENS_FIXTURE_MONGO_EXCLUSIONS],
    status: { $in: ["FINISHED", "FT"] },
    kickoffAt: { $exists: true },
  };
}

async function historicalMatches(month?: string) {
  const db = await getDb();
  const query = historicalQuery();
  const rows = await db.collection<MatchRecord>("matches").find(query).sort({ kickoffAt: 1 }).limit(100000).toArray();
  return rows.filter((match) =>
    (!month || historicalMonth(match.kickoffAt) === month) &&
    isSupportedMensFootballFixture(match) &&
    matchSeoEligibility(match) === "SEO_INDEXABLE",
  );
}

export async function historicalResultSitemapNames() {
  const rows = await historicalMatches();
  return [...new Set(rows.map((match) => historicalMonth(match.kickoffAt))
    .filter((month): month is string => Boolean(month))
    .map((month) => `matches-results-${month}-0001.xml.gz`))].sort();
}

export async function sitemapIndexEntries(): Promise<SitemapEntry[]> {
  const children = ["core.xml.gz", "locales-fa.xml.gz", "locales-en.xml.gz", "leagues.xml.gz", "editorial-0001.xml.gz"];
  const [teams, matches, historical] = await Promise.all([
    entriesForSitemap("teams"), entriesForSitemap("matches"), historicalResultSitemapNames(),
  ]);
  if (teams.length) children.push("teams-0001.xml.gz");
  if (matches.length) children.push("matches-active-0001.xml.gz");
  children.push(...historical);
  return children.map((name) => ({ url: `${SITE_URL}/sitemaps/${name}` }));
}

export async function sitemapIndexResponse() {
  try {
    return new Response(sitemapXml(await sitemapIndexEntries(), true), {
      headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300, stale-while-revalidate=600" },
    });
  } catch {
    return new Response("Sitemap temporarily unavailable", { status: 503, headers: { "Retry-After": "300", "Cache-Control": "no-store" } });
  }
}

const staticPaths = ["", "/matches", "/football-predictions", "/football-predictions/today", "/football-predictions/tomorrow", "/correct-score-predictions", "/football-prediction-strategy", "/results", "/how-scoring-works", "/telegram-football-predictions", "/bale-football-predictions", "/lowblock", "/lowblock/standings", "/leaderboard", "/help", "/fa", "/en", ...["fa", "en"].flatMap((locale) => ["football-predictions", "how-scoring-works", "telegram-football-predictions", "bale-football-predictions"].map((slug) => `/${locale}/${slug}`))];

export async function entriesForSitemap(name: string): Promise<SitemapEntry[]> {
  if (name === "static") return staticPaths.filter((path) => !/^\/(fa|en)(\/|$)/.test(path) && !["/correct-score-predictions", "/football-prediction-strategy", "/how-scoring-works", "/help", "/results"].includes(path)).map((path) => ({ url: `${SITE_URL}${path}` }));
  if (name === "locales-fa") return staticPaths.filter((path) => path === "/fa" || path.startsWith("/fa/")).map((path) => ({ url: `${SITE_URL}${path}` }));
  if (name === "locales-en") return staticPaths.filter((path) => path === "/en" || path.startsWith("/en/")).map((path) => ({ url: `${SITE_URL}${path}` }));
  if (name === "editorial") return ["/correct-score-predictions", "/football-prediction-strategy", "/how-scoring-works", "/help", "/results"].map((path) => ({ url: `${SITE_URL}${path}` }));
  if (name === "leagues") return LEAGUES.map((league) => ({ url: `${SITE_URL}/leagues/${league.code}` }));
  if (name === "matches") {
    let matches: MatchRecord[] = [];
    try {
      const db = await getDb();
      const now = Date.now();
      matches = await db.collection<MatchRecord>("matches").find({
        ...historicalQuery(),
        status: { $nin: ["FINISHED", "FT", "VOID", "CANCELLED", "POSTPONED"] },
        kickoffAt: { $gte: new Date(now - 864e5), $lte: new Date(now + 14 * 864e5) },
      }).sort({ kickoffAt: 1 }).limit(5000).toArray();
      matches = matches.filter(isSupportedMensFootballFixture);
    } catch (error) { const cached = lastGood.get(name); if (cached) return cached; throw error; }
    const entries = matches.filter((match) => !["FINISHED", "FT"].includes(String(match.status).toUpperCase()) && matchSeoEligibility(match) === "SEO_INDEXABLE").map((match) => ({ url: `${SITE_URL}${match.publicMatchId ? matchPublicPath(match) : `/matches/${encodeURIComponent(match.providerMatchId)}`}`, lastModified: match.updatedAt ?? match.kickoffAt }));
    lastGood.set(name, entries);
    return entries;
  }
  const resultName = /^matches-results-(\d{4}-\d{2})(?:-0001)?(?:\.xml\.gz)?$/.exec(name);
  if (resultName) {
    let matches: any[] = [];
    try { matches = await historicalMatches(resultName[1]); } catch (error) { const cached = lastGood.get(name); if (cached) return cached; throw error; }
    const entries = matches.map((match) => ({ url: `${SITE_URL}${match.publicMatchId ? matchPublicPath(match) : `/matches/${encodeURIComponent(match.providerMatchId)}`}`, lastModified: match.updatedAt ?? match.kickoffAt }));
    lastGood.set(name, entries);
    return entries;
  }
  if (name === "teams") {
    try {
      const db = await getDb();
      const teams = await db.collection<any>("teams").find({}, { projection: { name: 1, sourceName: 1, slug: 1, updatedAt: 1 } }).limit(2000).toArray();
      const entries = teams.filter((team) => team.slug && (team.name || team.sourceName)).map((team) => ({ url: `${SITE_URL}/teams/${team.slug || cleanTeamSlug(team.name || team.sourceName)}`, lastModified: team.updatedAt }));
      lastGood.set(name, entries);
      return entries;
    } catch (error) { const cached = lastGood.get(name); if (cached) return cached; throw error; }
  }
  return [];
}

export function sitemapXml(entries: SitemapEntry[], includeIndex = false) {
  entries = [...new Map(entries.map((entry) => [entry.url, entry])).values()];
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  if (includeIndex) return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map((entry) => `<sitemap><loc>${escape(entry.url)}</loc></sitemap>`).join("")}</sitemapindex>`;
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map((entry) => `<url><loc>${escape(entry.url)}</loc>${entry.lastModified && Number.isFinite(new Date(entry.lastModified).getTime()) ? `<lastmod>${new Date(entry.lastModified).toISOString()}</lastmod>` : ""}</url>`).join("")}</urlset>`;
}
