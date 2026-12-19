import type { Metadata } from "next";
import Link from "next/link";
import { getMatches } from "@/lib/football/data";
import { getLeague } from "@/lib/football/leagues";
import { matchPublicPath } from "@/lib/football/publicMatch";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tomorrow's Football Predictions",
  description: "Browse tomorrow's football fixtures and prepare correct-score predictions on LowBlock.",
  alternates: { canonical: "/football-predictions/tomorrow" },
  openGraph: {
    title: "Tomorrow's Football Predictions | LowBlock",
    description: "Tomorrow's football fixtures, kick-off times, competitions, and prediction pages.",
    url: "https://lowblock.ir/football-predictions/tomorrow",
    type: "website",
  },
};

function tehranDateKey(value: Date | string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(new Date(value));
}

export default async function TomorrowFootballPredictionsPage() {
  let matches: Awaited<ReturnType<typeof getMatches>> = [];
  try { matches = await getMatches({ limit: 80 }); } catch { matches = []; }
  const tomorrowDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const tomorrow = tehranDateKey(tomorrowDate);
  const tomorrowMatches = matches.filter((match) => tehranDateKey(match.kickoffAt) === tomorrow);

  return (
    <main className="min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32">
      <div className="mx-auto max-w-5xl">
        <p className="text-xs font-black tracking-[.2em] text-brand">LOWBLOCK / TOMORROW</p>
        <h1 className="mt-4 text-4xl font-black md:text-6xl">Tomorrow&apos;s Football Predictions</h1>
        <p className="mt-5 max-w-3xl text-base leading-8 text-white/65">Plan your predictions for tomorrow&apos;s football fixtures. Each match page contains the competition, kick-off time, public prediction experience, and current match status.</p>
        <section className="mt-10" aria-labelledby="tomorrow-fixtures-heading">
          <h2 id="tomorrow-fixtures-heading" className="text-2xl font-black">Tomorrow&apos;s fixtures</h2>
          {tomorrowMatches.length ? <ul className="mt-4 grid gap-3 md:grid-cols-2">{tomorrowMatches.map((match) => <li key={match.providerMatchId}><Link href={matchPublicPath(match)} className="block rounded-2xl border border-white/10 bg-white/[.03] p-5 transition hover:border-brand/50"><span className="block text-lg font-black">{match.homeTeam.name} vs {match.awayTeam.name}</span><span className="mt-2 block text-sm text-white/55">{getLeague(match.leagueCode)?.enName ?? match.leagueCode} · {new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt))}</span></Link></li>)}</ul> : <p className="mt-4 rounded-2xl border border-dashed border-white/15 p-6 text-white/55">Tomorrow&apos;s schedule is being refreshed. Visit the matches page for the latest fixtures.</p>}
        </section>
        <div className="mt-10 flex flex-wrap gap-4 text-sm font-bold"><Link href="/football-predictions/today" className="text-brand">Today&apos;s predictions</Link><Link href="/matches" className="text-brand">All fixtures</Link><Link href="/leagues" className="text-brand">Browse competitions</Link></div>
      </div>
    </main>
  );
}
