import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { currentUserId } from "@/lib/auth/session";
import { getMatch, getMatchByPublicId, getMatches, getPredictions } from "@/lib/football/data";
import { getLeague } from "@/lib/football/leagues";
import { teamName } from "@/lib/football/team-names";
import { cleanTeamSlug } from "@/lib/football/teams";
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
  return publicId ? getMatchByPublicId(Number(publicId)) : getMatch(decoded);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const match = await matchFromParams(params);
  if (!match) return { title: "Match not found", robots: { index: false, follow: false } };
  const league = getLeague(match.leagueCode);
  const title = `${match.homeTeam.name} vs ${match.awayTeam.name} Predictions`;
  return {
    title,
    description: `Predict ${match.homeTeam.name} vs ${match.awayTeam.name}${league ? ` in the ${league.enName}` : ""} on LowBlock.`,
    alternates: { canonical: match.publicMatchId ? matchPublicPath(match) : `/matches/${encodeURIComponent(match.providerMatchId)}` },
    openGraph: { title, description: `Make your football prediction for ${title} on LowBlock.`, type: "website" },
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
    .map(({ providerMatchId, homeTeam, awayTeam, kickoffAt }) => ({ providerMatchId, homeTeam, awayTeam, kickoffAt }));
  const pick = predictions.get(match.providerMatchId);
  const home = teamName("en", match.homeTeam.id, match.homeTeam.name, undefined, match.homeTeam.faName);
  const away = teamName("en", match.awayTeam.id, match.awayTeam.name, undefined, match.awayTeam.faName);
  const isFinished = ["FINISHED", "FT"].includes(String(match.status).toUpperCase());
  const scoreText = isFinished && match.homeGoals !== null && match.awayGoals !== null
    ? `Final score: ${home} ${match.homeGoals}–${match.awayGoals} ${away}.`
    : null;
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
    url: `https://lowblock.ir/matches/${encodeURIComponent(match.providerMatchId)}`,
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://lowblock.ir/" },
      { "@type": "ListItem", position: 2, name: "Football predictions", item: "https://lowblock.ir/matches" },
      ...(league ? [{ "@type": "ListItem", position: 3, name: league.enName, item: `https://lowblock.ir/leagues/${league.code}` }] : []),
      { "@type": "ListItem", position: league ? 4 : 3, name: `${home} vs ${away}`, item: `https://lowblock.ir/matches/${encodeURIComponent(match.providerMatchId)}` },
    ],
  };

  const { _id, rawApiResponse, providerMinute, ...clientMatch } = match;
  return <>
    <main className="min-h-screen px-4 pb-8 pt-24 md:px-8 md:pt-32">
      <article className="mx-auto max-w-5xl rounded-[2rem] border border-white/[.08] bg-white/[.03] p-6 md:p-10">
        <p className="text-xs font-black tracking-[.16em] text-brand">FOOTBALL MATCH PREDICTION</p>
        <h1 className="mt-3 text-3xl font-black md:text-5xl">{home} vs {away} Predictions</h1>
        <p className="mt-4 max-w-3xl text-sm leading-8 text-white/65">
          {league ? `${league.enName} · ` : "Football · "}
          Kick-off: {new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt))}.
          {scoreText ? ` ${scoreText} Review the final result and prediction performance below.` : " Submit a correct-score prediction before kick-off and compare with the LowBlock community."}
        </p>
        <nav className="mt-5 flex flex-wrap gap-3 text-sm font-bold" aria-label="Match navigation">
          <a href="/matches" className="text-brand">All football predictions</a>
          {league ? <a href={`/leagues/${league.code}`} className="text-brand">{league.enName} predictions</a> : null}
          <a href={`/teams/${cleanTeamSlug(home)}`} className="text-brand">{home}</a>
          <a href={`/teams/${cleanTeamSlug(away)}`} className="text-brand">{away}</a>
        </nav>
      </article>
    </main>
    <MatchPageExperience match={clientMatch} initial={pick && { homeGoals: pick.homeGoals, awayGoals: pick.awayGoals }}
      leagueName={league?.enName ?? "Football match"} leagueFaName={league?.faName ?? "مسابقه فوتبال"}
      relatedMatches={relatedMatches} showIntelligence={intelligenceEnabled} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(eventJsonLd) }} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
  </>;
}
