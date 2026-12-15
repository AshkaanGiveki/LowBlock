import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { currentUserId } from "@/lib/auth/session";
import { getMatch, getMatchByPublicId, getMatches, getPredictions } from "@/lib/football/data";
import { getLeague } from "@/lib/football/leagues";
import { teamName } from "@/lib/football/team-names";
import { matchPublicPath, publicMatchIdFromPath } from "@/lib/football/publicMatch";
import { MatchPageExperience } from "@/components/MatchPageExperience";
import { matchIntelligenceRolloutEnabled } from "@/lib/football/intelligence/rollout";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ matchId: string }> };

async function matchFromParams(params: Props["params"]) {
  const { matchId } = await params;
  if (!matchId || matchId.length > 100) return null;
  let decoded: string;
  try { decoded = decodeURIComponent(matchId); } catch { return null; }
  const publicId = publicMatchIdFromPath(decoded);
  if (publicId) {
    const match = await getMatchByPublicId(Number(publicId));
    if (match) return getMatch(match.providerMatchId);
    const legacy = await getMatch(publicId);
    return legacy && matchPublicPath(legacy) === `/matches/${decoded}` ? legacy : null;
  }
  return getMatch(decoded);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const match = await matchFromParams(params);
  if (!match) return { title: "Match not found", robots: { index: false, follow: false } };
  const league = getLeague(match.leagueCode);
  const finished = ["FINISHED", "FT"].includes(String(match.status).toUpperCase());
  const names = `${match.homeTeam.name} vs ${match.awayTeam.name}`;
  const title = finished ? `${names} Result and Match Stats` : `${names} Predictions`;
  const description = finished ? `Final result${match.homeGoals != null && match.awayGoals != null ? `: ${match.homeGoals}–${match.awayGoals}` : ""}, match information and available statistics for ${names} on LowBlock.` : `Predict ${names}${league ? ` in the ${league.enName}` : ""} on LowBlock.`;
  return {
    title,
    description,
    alternates: { canonical: match.publicMatchId ? matchPublicPath(match) : `/matches/${encodeURIComponent(match.providerMatchId)}` },
    openGraph: { title, description, type: "website" },
  };
}

export default async function MatchPage({ params }: Props) {
  const match = await matchFromParams(params);
  if (!match) notFound();
  const requested = decodeURIComponent((await params).matchId);
  const canonicalPath = match.publicMatchId ? matchPublicPath(match) : null;
  if (canonicalPath && requested !== canonicalPath.slice("/matches/".length)) permanentRedirect(canonicalPath);
  const userId = await currentUserId();
  const intelligenceEnabled = matchIntelligenceRolloutEnabled(
    userId,
    Number(process.env.MATCH_INTELLIGENCE_ROLLOUT_PERCENT ?? 0),
    process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW === "true",
  );
  const predictions = await getPredictions([match.providerMatchId], userId ?? "guest");
  const league = getLeague(match.leagueCode);
  const relatedMatches = (await getMatches({ leagueCode: match.leagueCode, limit: 8 }))
    .filter((item) => item.providerMatchId !== match.providerMatchId)
    .slice(0, 3)
    .map((item) => ({
      providerMatchId: item.providerMatchId,
      publicMatchId: item.publicMatchId,
      homeTeam: item.homeTeam,
      awayTeam: item.awayTeam,
      kickoffAt: item.kickoffAt,
      href: item.publicMatchId ? matchPublicPath(item) : `/matches/${encodeURIComponent(item.providerMatchId)}`,
    }));
  const pick = predictions.get(match.providerMatchId);
  const home = teamName("en", match.homeTeam.id, match.homeTeam.name, undefined, match.homeTeam.faName);
  const away = teamName("en", match.awayTeam.id, match.awayTeam.name, undefined, match.awayTeam.faName);
  const canonicalUrl = `https://lowblock.ir${canonicalPath ?? `/matches/${encodeURIComponent(match.providerMatchId)}`}`;
  const eventJsonLd = {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    name: `${home} vs ${away}`,
    sport: "Football",
    description: `Public football prediction page for ${home} vs ${away}${league ? ` in the ${league.enName}` : ""}.`,
    identifier: match.providerMatchId,
    startDate: new Date(match.kickoffAt).toISOString(),
    competitor: [{ "@type": "SportsTeam", name: home }, { "@type": "SportsTeam", name: away }],
    url: canonicalUrl,
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://lowblock.ir/" },
      { "@type": "ListItem", position: 2, name: "Football predictions", item: "https://lowblock.ir/matches" },
      ...(league ? [{ "@type": "ListItem", position: 3, name: league.enName, item: `https://lowblock.ir/leagues/${league.code}` }] : []),
      { "@type": "ListItem", position: league ? 4 : 3, name: `${home} vs ${away}`, item: canonicalUrl },
    ],
  };

  const { _id, rawApiResponse, providerMinute, ...clientMatch } = match;
  return <>
    <MatchPageExperience match={clientMatch} initial={pick && { homeGoals: pick.homeGoals, awayGoals: pick.awayGoals }}
      leagueName={league?.enName ?? "Football match"} leagueFaName={league?.faName ?? "مسابقه فوتبال"} leagueCode={league?.code}
      relatedMatches={relatedMatches} showIntelligence={intelligenceEnabled} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(eventJsonLd).replace(/</g, "\\u003c") }} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, "\\u003c") }} />
  </>;
}
