import type { MetadataRoute } from "next";
import { getMatches } from "@/lib/football/data";
import { LEAGUES } from "@/lib/football/leagues";
import { getDb } from "@/lib/db/mongo";
import { cleanTeamSlug } from "@/lib/football/teams";
import { matchPublicPath } from "@/lib/football/publicMatch";

const siteUrl = "https://lowblock.ir";
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticPaths = [
    "",
    "/football-predictions",
    "/football-predictions/today",
    "/football-predictions/tomorrow",
    "/how-scoring-works",
    "/telegram-football-predictions",
    "/bale-football-predictions",
    "/lowblock",
    "/lowblock/standings",
    "/leaderboard",
    "/help",
    "/fa",
    "/en",
    ...["fa", "en"].flatMap((locale) =>
      [
        "football-predictions",
        "how-scoring-works",
        "telegram-football-predictions",
        "bale-football-predictions",
      ].map((slug) => `/${locale}/${slug}`),
    ),
  ];
  const staticPages = staticPaths.map((path) => ({
    url: `${siteUrl}${path}`,
    changeFrequency:
      path === "" || path === "/fa" || path === "/en"
        ? ("daily" as const)
        : ("weekly" as const),
    priority: path === "" ? 1 : 0.7,
  }));
  const leaguePages = LEAGUES.map((league) => ({
    url: `${siteUrl}/leagues/${league.code}`,
    changeFrequency: "daily" as const,
    priority: 0.8,
  }));
  let matches: Awaited<ReturnType<typeof getMatches>> = [];
  try {
    matches = await getMatches({ limit: 500 });
  } catch {
    matches = [];
  }
  const matchPages = matches.map((match) => ({
    url: `${siteUrl}${matchPublicPath(match)}`,
    lastModified: new Date(match.updatedAt ?? match.kickoffAt),
    changeFrequency: "hourly" as const,
    priority: 0.65,
  }));
  let teamPages: MetadataRoute.Sitemap = [];
  try {
    const db = await getDb();
    const teams = await db.collection<any>("teams").find({}, { projection: { name: 1, sourceName: 1, slug: 1, updatedAt: 1 } }).limit(2000).toArray();
    teamPages = teams.filter((team) => team.name || team.sourceName).map((team) => ({
      url: `${siteUrl}/teams/${team.slug || cleanTeamSlug(team.name || team.sourceName)}`,
      ...(team.updatedAt ? { lastModified: new Date(team.updatedAt) } : {}),
      changeFrequency: "weekly" as const,
      priority: 0.55,
    }));
  } catch { teamPages = []; }
  return [...staticPages, ...leaguePages, ...teamPages, ...matchPages];
}
