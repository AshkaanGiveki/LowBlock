import type { Metadata } from "next";
import Link from "next/link";
import { getMatches } from "@/lib/football/data";
import { getLeague } from "@/lib/football/leagues";
import { matchPublicPath } from "@/lib/football/publicMatch";
import { ResultsArenaList } from "@/components/ResultsArenaList";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Football Results and Prediction Reviews", description: "Review recent football results and LowBlock prediction pages for completed public fixtures.", alternates: { canonical: "/results" } };

export default async function ResultsPage() {
  let matches: Awaited<ReturnType<typeof getMatches>> = [];
  try { matches = await getMatches({ limit: 80 }); } catch { matches = []; }
  const completed = matches.filter((match) => ["FINISHED", "FT"].includes(String(match.status).toUpperCase())).slice(-24).reverse();
  const leagueNames = Object.fromEntries(completed.map((match) => [match.leagueCode, getLeague(match.leagueCode)?.enName ?? match.leagueCode]));
  return <main className="results-arena min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32"><div className="mx-auto max-w-5xl"><p className="text-xs font-black tracking-[.2em] text-brand">LOWBLOCK / RESULTS</p><h1 className="mt-4 text-4xl font-black md:text-6xl">Recent football results</h1><p className="mt-5 max-w-3xl text-base leading-8 text-white/65">Review completed public fixtures, final scores, and prediction performance where results are available from the verified match feed.</p>{completed.length ? <><ul className="results-mobile-list mt-10 grid gap-3 md:grid-cols-2">{completed.map((match) => <li key={match.providerMatchId}><Link href={matchPublicPath(match)} className="block rounded-2xl border border-white/10 bg-white/[.03] p-5 transition hover:border-brand/50"><span className="block text-lg font-black">{match.homeTeam.name} {match.homeGoals ?? "–"} : {match.awayGoals ?? "–"} {match.awayTeam.name}</span><span className="mt-2 block text-sm text-white/50">{getLeague(match.leagueCode)?.enName ?? match.leagueCode} · Completed match review</span></Link></li>)}</ul><ResultsArenaList matches={completed} leagueNames={leagueNames} /></> : <p className="mt-10 rounded-2xl border border-dashed border-white/15 p-6 text-white/55">No recent completed fixtures are available in the public feed.</p>}<Link href="/matches" className="mt-9 inline-flex text-sm font-bold text-brand">Browse upcoming predictions</Link></div></main>;
}
