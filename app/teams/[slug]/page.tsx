import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db/mongo";
import { cleanTeamSlug } from "@/lib/football/teams";
import { getMatches } from "@/lib/football/data";
import { getLeague } from "@/lib/football/leagues";
import { matchPublicPath } from "@/lib/football/publicMatch";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

async function teamFromParams(params: Props["params"]) {
  const { slug } = await params;
  const db = await getDb();
  return db.collection<any>("teams").findOne({ slug: cleanTeamSlug(slug) });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const team = await teamFromParams(params);
  if (!team) return { title: "Team not found", robots: { index: false, follow: false } };
  const name = team.name || team.sourceName;
  return {
    title: `${name} Football Fixtures and Predictions`,
    description: `Follow ${name} football fixtures, results, competitions, and public score predictions on LowBlock.`,
    alternates: { canonical: `/teams/${team.slug || cleanTeamSlug(name)}` },
    openGraph: { title: `${name} Football Fixtures and Predictions | LowBlock`, description: `Current fixtures and prediction pages for ${name}.`, type: "website" },
  };
}

export default async function TeamPage({ params }: Props) {
  const team = await teamFromParams(params);
  if (!team) notFound();
  const name = team.name || team.sourceName;
  const slug = String(team.slug || cleanTeamSlug(name));
  const providerIds = new Set(Object.values(team.providerIds || {}).map(String));
  if (team.providerTeamId) providerIds.add(String(team.providerTeamId));
  let matches: Awaited<ReturnType<typeof getMatches>> = [];
  try { matches = await getMatches({ limit: 500 }); } catch { matches = []; }
  const teamMatches = matches.filter((match) => providerIds.has(String(match.homeTeam.id)) || providerIds.has(String(match.awayTeam.id)) || match.homeTeam.name === name || match.awayTeam.name === name).slice(0, 24);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SportsTeam",
    name,
    url: `https://lowblock.ir/teams/${slug}`,
    ...(team.logoUrl || team.crestUrl ? { image: team.logoUrl || team.crestUrl } : {}),
  };
  return <>
    <main className="team-profile-arena min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32"><div className="mx-auto max-w-6xl">
      <section className="team-profile-hero relative overflow-hidden rounded-[2rem] border border-brand/20 bg-[radial-gradient(circle_at_85%_10%,rgba(32,184,121,.25),transparent_35%),linear-gradient(145deg,#14251c,#0a0f0c)] p-7 md:p-12"><div className="relative flex items-center gap-5">{(team.logoUrl || team.crestUrl) ? <img src={team.logoUrl || team.crestUrl} alt={`${name} crest`} className="h-20 w-20 rounded-2xl object-contain" /> : <span className="grid h-20 w-20 place-items-center rounded-2xl border border-brand/30 bg-brand/10 text-2xl font-black text-brand">{name.slice(0, 1)}</span>}<div><p className="text-xs font-black tracking-[.2em] text-brand">LOWBLOCK / TEAM</p><h1 className="mt-2 text-4xl font-black md:text-6xl">{name}</h1><p className="mt-3 text-white/60">Football fixtures, results, competitions, and public predictions.</p></div></div></section>
      <section className="mt-10" aria-labelledby="team-fixtures-heading"><div className="flex items-end justify-between gap-4"><div><p className="text-xs font-black tracking-[.16em] text-brand">CURRENT SCHEDULE</p><h2 id="team-fixtures-heading" className="mt-2 text-2xl font-black">{name} fixtures and results</h2></div><Link href="/matches" className="text-sm font-bold text-brand">All fixtures</Link></div>{teamMatches.length ? <ul className="team-fixture-list mt-5 grid gap-3 md:grid-cols-2">{teamMatches.map((match) => <li key={match.providerMatchId}><Link href={matchPublicPath(match)} className="team-fixture-row block rounded-2xl border border-white/10 bg-white/[.03] p-5 transition hover:border-brand/50"><span className="block text-lg font-black">{match.homeTeam.name} vs {match.awayTeam.name}</span><span className="mt-2 block text-sm text-white/55">{getLeague(match.leagueCode)?.enName ?? match.leagueCode} · {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt))}</span></Link></li>)}</ul> : <p className="mt-5 rounded-2xl border border-dashed border-white/15 p-6 text-white/55">No current public fixtures are available for this team.</p>}</section>
    </div></main><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
  </>;
}
