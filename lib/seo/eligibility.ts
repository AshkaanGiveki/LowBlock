import type { MatchRecord } from "@/lib/football/data";
import { getLeague } from "@/lib/football/leagues";

export type SeoExclusionReason = "SEO_INDEXABLE" | "SEO_EXCLUDED_CANCELLED" | "SEO_EXCLUDED_UNSUPPORTED" | "SEO_EXCLUDED_DUPLICATE" | "SEO_EXCLUDED_EMPTY" | "SEO_EXCLUDED_MISSING_DATA";

export function matchSeoEligibility(match: MatchRecord): SeoExclusionReason {
  if (!match.providerMatchId || !match.homeTeam?.name || !match.awayTeam?.name || !match.kickoffAt || !Number.isFinite(new Date(match.kickoffAt).getTime())) return "SEO_EXCLUDED_MISSING_DATA";
  if (match.duplicateOf) return "SEO_EXCLUDED_DUPLICATE";
  if (["VOID", "CANCELLED", "POSTPONED"].includes(String(match.status).toUpperCase())) return "SEO_EXCLUDED_CANCELLED";
  if (!getLeague(match.leagueCode) || !match.rawApiResponse) return "SEO_EXCLUDED_UNSUPPORTED";
  return "SEO_INDEXABLE";
}
