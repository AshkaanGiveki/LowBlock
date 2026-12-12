import type { Metadata } from "next";
import Link from "next/link";
import { getMatches } from "@/lib/football/data";
import { getLeague } from "@/lib/football/leagues";
import { matchPublicPath } from "@/lib/football/publicMatch";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Today's Football Predictions",
  description: "See today's football fixtures and make correct-score predictions on LowBlock before kick-off.",
  alternates: { canonical: "/football-predictions/today" },
  openGraph: {
    title: "Today's Football Predictions | LowBlock",
    description: "Current football fixtures, kick-off times, competitions, and public score predictions.",
    url: "https://lowblock.ir/football-predictions/today",
    type: "website",
  },
};

function tehranDateKey(value: Date | string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(new Date(value));
}

export default async function TodayFootballPredictionsPage() {
  let matches: Awaited<ReturnType<typeof getMatches>> = [];
  try {
    matches = await getMatches({ limit: 80 });
  } catch {
    matches = [];
  }
  const today = tehranDateKey(new Date());
  const todayMatches = matches.filter((match) => tehranDateKey(match.kickoffAt) === today);

  return (
    <main className="min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32">
      <div className="mx-auto max-w-5xl">
        <p className="text-xs font-black tracking-[.2em] text-brand">LOWBLOCK / TODAY</p>
        <h1 className="mt-4 text-4xl font-black md:text-6xl">Today&apos;s Football Predictions</h1>
        <p className="mt-5 max-w-3xl text-base leading-8 text-white/65">
          Browse today&apos;s football fixtures, check each competition and kick-off time, and submit a correct-score prediction before the match starts.
        </p>
        <section className="mt-10" aria-labelledby="today-fixtures-heading">
          <h2 id="today-fixtures-heading" className="text-2xl font-black">Today&apos;s fixtures</h2>
          {todayMatches.length ? (
            <ul className="mt-4 grid gap-3 md:grid-cols-2">
              {todayMatches.map((match) => (
                <li key={match.providerMatchId}>
                  <Link href={matchPublicPath(match)} className="block rounded-2xl border border-white/10 bg-white/[.03] p-5 transition hover:border-brand/50">
                    <span className="block text-lg font-black">{match.homeTeam.name} vs {match.awayTeam.name}</span>
                    <span className="mt-2 block text-sm text-white/55">
                      {getLeague(match.leagueCode)?.enName ?? match.leagueCode} · {new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt))}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 rounded-2xl border border-dashed border-white/15 p-6 text-white/55">Today&apos;s schedule is being refreshed. Visit the matches page for the latest fixtures.</p>
          )}
        </section>
        <div className="mt-10 flex flex-wrap gap-4 text-sm font-bold">
          <Link href="/matches" className="text-brand">All football predictions</Link>
          <Link href="/football-predictions" className="text-brand">How LowBlock predictions work</Link>
          <Link href="/leagues" className="text-brand">Browse competitions</Link>
        </div>
      </div>
    </main>
  );
}
