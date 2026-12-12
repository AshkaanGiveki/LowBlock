import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMatches } from "@/lib/football/data";
import { getLeague } from "@/lib/football/leagues";
import { matchPublicPath } from "@/lib/football/publicMatch";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ date: string }> };
function validDate(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T12:00:00Z`).getTime()); }
export async function generateMetadata({ params }: Props): Promise<Metadata> { const { date } = await params; return { title: `Football Results ${date}`, description: `Verified public football results and prediction reviews for ${date} on LowBlock.`, alternates: { canonical: `/results/${date}` } }; }
export default async function ResultsDatePage({ params }: Props) { const { date } = await params; if (!validDate(date)) notFound(); let matches: Awaited<ReturnType<typeof getMatches>> = []; try { matches = await getMatches({ limit: 80 }); } catch { matches = []; } const rows = matches.filter((match) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt)) === date && ["FINISHED", "FT"].includes(String(match.status).toUpperCase())); return <main className="min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32"><div className="mx-auto max-w-5xl"><p className="text-xs font-black tracking-[.2em] text-brand">LOWBLOCK / RESULTS / {date}</p><h1 className="mt-4 text-4xl font-black md:text-6xl">Football results for {date}</h1>{rows.length ? <ul className="mt-10 grid gap-3 md:grid-cols-2">{rows.map((match) => <li key={match.providerMatchId}><Link href={matchPublicPath(match)} className="block rounded-2xl border border-white/10 bg-white/[.03] p-5 hover:border-brand/50"><span className="block text-lg font-black">{match.homeTeam.name} {match.homeGoals ?? "–"} : {match.awayGoals ?? "–"} {match.awayTeam.name}</span><span className="mt-2 block text-sm text-white/50">{getLeague(match.leagueCode)?.enName ?? match.leagueCode}</span></Link></li>)}</ul> : <p className="mt-10 rounded-2xl border border-dashed border-white/15 p-6 text-white/55">No verified public results are available for this date.</p>}<Link href="/results" className="mt-9 inline-flex text-sm font-bold text-brand">Recent results</Link></div></main>; }
