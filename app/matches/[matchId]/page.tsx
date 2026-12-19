import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { currentUserId } from "@/lib/auth/session";
import { getMatch, getMatchByPublicId, getMatchByPublicSlug, getMatches, getPredictions } from "@/lib/football/data";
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
  const decoded = decodeURIComponent(matchId);
  const publicId = publicMatchIdFromPath(decoded);
  if (publicId) {
    return (await getMatchByPublicId(Number(publicId))) ?? getMatch(publicId);
  }
  return getMatch(decoded);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const match = await matchFromParams(params);
  if (!match) return { title: "Match not found", robots: { index: false, follow: false } };
  const league = getLeague(match.leagueCode);
  const finished = ["FINISHED", "FT"].includes(String(match.status).toUpperCase());
  const title = `${match.homeTeam.name} vs ${match.awayTeam.name} ${finished ? "Result & Prediction Review" : "Score Prediction"}`;
  const kickoffDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt));
  const description = finished
    ? `See the ${match.homeTeam.name} vs ${match.awayTeam.name} final score and review predictions on LowBlock.`
    : `Predict ${match.homeTeam.name} vs ${match.awayTeam.name} before kick-off on ${kickoffDate}${league ? ` in ${league.enName}` : ""}. Make your score prediction on LowBlock.`;
  return {
    title,
    description,
    alternates: { canonical: match.publicMatchId ? matchPublicPath(match) : `/matches/${encodeURIComponent(match.providerMatchId)}` },
    openGraph: { title, description, url: `https://lowblock.ir${match.publicMatchId ? matchPublicPath(match) : `/matches/${encodeURIComponent(match.providerMatchId)}`}`, type: "website" },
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
  const isFinished = ["FINISHED", "FT"].includes(String(match.status).toUpperCase());
  // Only describe a venue when it exists in verified provider match data.
  // A fabricated stadium/address would make Event structured data misleading.
  const raw = match.rawApiResponse && typeof match.rawApiResponse === "object"
    ? match.rawApiResponse as Record<string, unknown>
    : null;
  const rawFixture = raw?.fixture && typeof raw.fixture === "object"
    ? raw.fixture as Record<string, unknown>
    : null;
  const sourceVenue = rawFixture?.venue ?? raw?.venue;
  const venue = sourceVenue && typeof sourceVenue === "object"
    ? sourceVenue as Record<string, unknown>
    : null;
  const venueName = typeof venue?.name === "string" ? venue.name.trim() : "";
  const venueCity = typeof venue?.city === "string" ? venue.city.trim() : "";
  const eventLocation = venueName && venueCity ? {
    "@type": "Place",
    name: venueName,
    address: { "@type": "PostalAddress", addressLocality: venueCity },
  } : null;
  const eventJsonLd = {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    name: `${home} vs ${away}`,
    sport: "Football",
    description: `Public football prediction page for ${home} vs ${away}${league ? ` in the ${league.enName}` : ""}.`,
    identifier: match.providerMatchId,
    startDate: new Date(match.kickoffAt).toISOString(),
    eventStatus: isFinished ? "https://schema.org/EventCompleted" : "https://schema.org/EventScheduled",
    competitor: [{ "@type": "SportsTeam", name: home }, { "@type": "SportsTeam", name: away }],
    homeTeam: { "@type": "SportsTeam", name: home },
    awayTeam: { "@type": "SportsTeam", name: away },
    ...(eventLocation ? { location: eventLocation } : {}),
    url: `https://lowblock.ir${matchPublicPath(match)}`,
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://lowblock.ir/" },
      { "@type": "ListItem", position: 2, name: "Football predictions", item: "https://lowblock.ir/matches" },
      ...(league ? [{ "@type": "ListItem", position: 3, name: league.enName, item: `https://lowblock.ir/leagues/${league.code}` }] : []),
      { "@type": "ListItem", position: league ? 4 : 3, name: `${home} vs ${away}`, item: `https://lowblock.ir${matchPublicPath(match)}` },
    ],
  };

  const { _id, rawApiResponse, providerMinute, ...clientMatch } = match;
  return <>
    <MatchPageExperience match={clientMatch} initial={pick && { homeGoals: pick.homeGoals, awayGoals: pick.awayGoals }}
      leagueName={league?.enName ?? "Football match"} leagueFaName={league?.faName ?? "مسابقه فوتبال"} leagueCode={league?.code}
      relatedMatches={relatedMatches} showIntelligence={intelligenceEnabled} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(eventJsonLd) }} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
  </>;
}
