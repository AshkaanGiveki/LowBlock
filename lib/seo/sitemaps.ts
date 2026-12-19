import { getMatches } from "@/lib/football/data";
import { getDb } from "@/lib/db/mongo";
import { getFootballProvider } from "@/lib/football/providerRegistry";
import { WOMENS_FIXTURE_MONGO_EXCLUSIONS, isSupportedMensFootballFixture } from "@/lib/football/fixtureEligibility";
import { LEAGUES, isEligibleInternationalFixture } from "@/lib/football/leagues";
import { cleanTeamSlug } from "@/lib/football/teams";
import { matchPublicPath } from "@/lib/football/publicMatch";
import { matchSeoEligibility } from "./eligibility";

export const SITE_URL = "https://lowblock.ir";
export type SitemapEntry = { url: string; lastModified?: Date | string };
const lastGood = new Map<string, SitemapEntry[]>();

const historicalMonthFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit" });

function historicalMonth(value: Date | string) {
  const parts = historicalMonthFormatter.formatToParts(new Date(value));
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
  const rows = await db.collection<any>("matches").find(historicalQuery()).sort({ kickoffAt: 1 }).limit(100000).toArray();
  return rows.filter((match) =>
    (!month || historicalMonth(match.kickoffAt) === month) &&
    isSupportedMensFootballFixture(match) &&
    matchSeoEligibility(match) === "SEO_INDEXABLE",
  );
}

export async function historicalResultSitemapNames() {
  const names = new Set<string>();
  try {
    const rows = await historicalMatches();
    for (const month of rows.map((match) => historicalMonth(match.kickoffAt)).filter(Boolean)) {
      names.add(`matches-results-${month}-0001.xml.gz`);
    }
  } catch {
    // The index must remain available even if the historical query is temporarily unavailable.
  }
  // Keep a deterministic archive window discoverable so cached index responses never
  // hide older result months. Empty months simply return an empty urlset.
  const cursor = new Date();
  cursor.setUTCDate(1);
  for (let offset = 0; offset < 36; offset += 1) {
    const year = cursor.getUTCFullYear();
    const month = String(cursor.getUTCMonth() + 1).padStart(2, "0");
    names.add(`matches-results-${year}-${month}-0001.xml.gz`);
    cursor.setUTCMonth(cursor.getUTCMonth() - 1);
  }
  return [...names].sort();
}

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
    // The normal match feed starts yesterday and is capped at 500 earliest fixtures.
    // Fetch future fixtures separately so large schedules cannot crowd tomorrow's
    // and next week's prediction pages out of Google's discovery sitemap.
    let upcoming: any[] = [];
    try {
      const db = await getDb();
      const now = new Date();
      const horizon = new Date(now.getTime() + 14 * 864e5);
      upcoming = await db.collection<any>("matches").find({
        provider: getFootballProvider().name,
        duplicateOf: { $exists: false },
        rawApiResponse: { $exists: true },
        status: "SCHEDULED",
        kickoffAt: { $gte: now, $lte: horizon },
        $nor: [{ leagueCode: "TR_SC", "rawApiResponse.league.id": 207 }, ...WOMENS_FIXTURE_MONGO_EXCLUSIONS],
      }).sort({ kickoffAt: 1 }).limit(3000).toArray();
    } catch {
      // Keep the normal sitemap available if the expanded future query fails.
    }
    const unique = new Map<string, SitemapEntry>();
    for (const match of [...matches, ...upcoming]) {
      if (!isSupportedMensFootballFixture(match) || matchSeoEligibility(match) !== "SEO_INDEXABLE") continue;
      if (match.featuredNationalFixture !== true && !isEligibleInternationalFixture(match.leagueCode, match.homeTeam.name, match.awayTeam.name)) continue;
      const url = `${SITE_URL}${matchPublicPath(match)}`;
      unique.set(url, { url, lastModified: match.updatedAt ?? match.kickoffAt });
    }
    const entries = [...unique.values()];
    if (entries.length) lastGood.set(name, entries);
    return entries.length ? entries : (lastGood.get(name) ?? []);
  }
  const resultName = /^matches-results-(\d{4}-\d{2})(?:-0001)?(?:\.xml\.gz)?$/.exec(name);
  if (resultName) {
    let matches: any[] = [];
    try { matches = await historicalMatches(resultName[1]); } catch { matches = []; }
    const entries = matches.map((match) => ({ url: `${SITE_URL}${matchPublicPath(match)}`, lastModified: match.updatedAt ?? match.kickoffAt }));
    if (entries.length) lastGood.set(name, entries);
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
