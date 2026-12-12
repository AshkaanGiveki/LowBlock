import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLeague } from "@/lib/football/leagues";
import { getMatches } from "@/lib/football/data";
import { getDb } from "@/lib/db/mongo";
import { getCanonicalLeaderboard } from "@/lib/domain/leaderboards";
import { currentUserId } from "@/lib/auth/session";
import { T } from "@/components/LanguageProvider";
import { BackButton } from "@/components/BackButton";
import { LeagueRoundRail } from "@/components/LeagueRoundRail";
import { LeagueStandings } from "@/components/LeagueStandings";
import { LeagueLogo } from "@/components/LeagueLogo";
import { LeaguePageSwitcher } from "@/components/LeaguePageSwitcher";
import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import { selectActiveRound } from "@/lib/football/rounds";

export const dynamic = "force-dynamic";

// Tournament fixtures and round metadata are the same for every visitor.
// They can be safely reused, while player identity remains request-specific.
const getCachedLeagueStructure = unstable_cache(async (code: string) => {
  const db = await getDb();
  const latest = await db.collection("matches").findOne(
    { leagueCode: code },
    { sort: { seasonStartYear: -1 }, projection: { seasonStartYear: 1 } },
  );
  const year = Number(latest?.seasonStartYear ?? new Date().getUTCFullYear());
  const [docs, storedRounds] = await Promise.all([
    db.collection<any>("matches").find(
      {
        leagueCode: code,
        seasonStartYear: year,
        matchday: { $gt: 0 },
        status: { $nin: ["VOID", "CANCELLED"] },
      },
      { projection: { matchday: 1, status: 1, kickoffAt: 1 } },
    ).toArray(),
    db.collection<any>("rounds")
      .find({ leagueCode: code, seasonId: String(year) })
      .sort({ number: 1 })
      .toArray(),
  ]);
  return { year, docs, storedRounds };
}, ["league-structure-v1"], { revalidate: 20, tags: ["matches", "rounds"] });

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const league = getLeague(code);
  if (!league)
    return {
      title: "League not found",
      robots: { index: false, follow: false },
    };
  return {
    title: `${league.enName} Football Predictions`,
    description: `Predict ${league.enName} matches, follow the league leaderboard, and compete on LowBlock.`,
    alternates: { canonical: `/leagues/${league.code}` },
  };
}

async function LeagueData({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const league = getLeague(code);
  if (!league) notFound();
  const { year, docs, storedRounds } = await getCachedLeagueStructure(code);
  let publicMatches: Awaited<ReturnType<typeof getMatches>> = [];
  try { publicMatches = await getMatches({ leagueCode: code, limit: 8 }); } catch { publicMatches = []; }
  const db = await getDb();
  const rows = await getCanonicalLeaderboard(
    db,
    { leagueCode: code, seasonStartYear: year },
    100,
  );
  const grouped = new Map<
    number,
    {
      number: number;
      count: number;
      active: boolean;
      completed: boolean;
      live: boolean;
      nextKickoffAt: number | null;
    }
  >();
  for (const match of docs) {
    const item = grouped.get(match.matchday) ?? {
      number: match.matchday,
      count: 0,
      active: false,
      completed: true,
      live: false,
      nextKickoffAt: null,
    };
    item.count++;
    item.completed = item.completed && match.status === "FINISHED";
    item.live = item.live || match.status === "LIVE";
    item.active =
      item.active ||
      item.live ||
      (match.status === "SCHEDULED" &&
        new Date(match.kickoffAt).getTime() > Date.now());
    const kickoff = new Date(match.kickoffAt).getTime();
    if (
      match.status === "SCHEDULED" &&
      kickoff > Date.now() &&
      (item.nextKickoffAt == null || kickoff < item.nextKickoffAt)
    ) {
      item.nextKickoffAt = kickoff;
    }
    grouped.set(match.matchday, item);
  }
  const rounds = (
    storedRounds.length
      ? storedRounds.map((round) => ({
          number: Number(round.number),
          count: grouped.get(Number(round.number))?.count ?? 0,
          active: round.status === "LIVE" || round.status === "UPCOMING",
          live: round.status === "LIVE",
          completed: round.status === "FINAL",
          nextKickoffAt: grouped.get(Number(round.number))?.nextKickoffAt ?? null,
        }))
      : [...grouped.values()]
  )
    .filter((round) => round.count > 0)
    .sort((a, b) => a.number - b.number);
  const activeNumber = selectActiveRound(rounds);
  const leagueJsonLd = { "@context": "https://schema.org", "@type": "SportsOrganization", name: league.enName, alternateName: league.faName, url: `https://lowblock.ir/leagues/${league.code}`, logo: `https://lowblock.ir${league.logo}`, sport: "Football", memberOf: { "@type": "SportsOrganization", name: "LowBlock" } };
  return (
    <><main className="min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32">
      <div className="mx-auto max-w-6xl">
        <BackButton />
        <LeaguePageSwitcher currentCode={code} />
        <section className="rounded-[2rem] border border-white/[.08] bg-[radial-gradient(circle_at_90%_0%,rgba(32,184,121,.24),transparent_38%),linear-gradient(145deg,#14251c,#0a0f0c)] p-6 md:p-9">
          <div className="flex min-w-0 items-center gap-4">
            <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-white/[.03] p-2">
              <LeagueLogo src={league.logo} className="h-full w-full" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-black tracking-[.2em] text-brand">
                <T fa={`لیگ · ${year}`} en={`LEAGUE · ${year}`} />
              </p>
              <h1 className="mt-1 truncate text-3xl font-black">
                <T fa={league.faName} en={league.enName} />
              </h1>
            </div>
          </div>
        </section>
        <LeagueRoundRail
          code={code}
          rounds={rounds.map((round) => ({
            ...round,
            active: round.number === activeNumber,
          }))}
        />
        <section className="mt-8 rounded-[2rem] border border-white/[.08] bg-white/[.03] p-6 md:p-8" aria-labelledby="league-fixtures-heading">
          <p className="text-xs font-black tracking-[.16em] text-brand">PUBLIC FIXTURES</p>
          <h2 id="league-fixtures-heading" className="mt-2 text-2xl font-black">{league.enName} football predictions</h2>
          <p className="mt-2 text-sm leading-7 text-white/60">Open a fixture for kick-off details, match status, and the public LowBlock prediction experience.</p>
          {publicMatches.length ? <ul className="mt-5 grid gap-3 md:grid-cols-2">{publicMatches.map((match) => <li key={match.providerMatchId}><a href={`/matches/${encodeURIComponent(match.providerMatchId)}`} className="block rounded-2xl border border-white/10 bg-black/10 p-4 transition hover:border-brand/50"><span className="block font-black">{match.homeTeam.name} vs {match.awayTeam.name}</span><span className="mt-1 block text-xs text-white/50">{new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt))}</span></a></li>)}</ul> : <p className="mt-5 text-sm text-white/50">Fixtures are being refreshed.</p>}
        </section>
        <Suspense
          fallback={
            <div className="mt-8 h-[620px] animate-pulse rounded-[2rem] bg-white/[.06]" />
          }
        >
          <LeagueStandings
            rows={rows}
            me={await currentUserId()}
            leagueCode={code}
          />
        </Suspense>
      </div>
    </main><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(leagueJsonLd) }} /></>
  );
}

function LeagueLoading() {
  return (
    <main className="min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32">
      <div className="mx-auto max-w-6xl animate-pulse space-y-5">
        <div className="h-10 w-32 rounded-xl bg-white/[.06]" />
        <div className="h-36 rounded-[2rem] bg-white/[.06]" />
        <div className="h-20 rounded-2xl bg-white/[.06]" />
        <div className="h-[620px] rounded-[2rem] bg-white/[.06]" />
      </div>
    </main>
  );
}

export default function LeaguePage(props: {
  params: Promise<{ code: string }>;
}) {
  return (
    <Suspense fallback={<LeagueLoading />}>
      <LeagueData {...props} />
    </Suspense>
  );
}
