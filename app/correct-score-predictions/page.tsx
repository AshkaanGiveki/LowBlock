import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Correct-Score Football Predictions Guide",
  description: "Learn how correct-score football predictions work, when picks lock, and how LowBlock scoring rewards accurate forecasts.",
  alternates: { canonical: "/correct-score-predictions" },
};

export default function CorrectScoreGuidePage() {
  return <main className="min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32"><article className="mx-auto max-w-4xl rounded-[2rem] border border-brand/20 bg-[radial-gradient(circle_at_90%_0%,rgba(32,184,121,.2),transparent_35%),linear-gradient(145deg,#14251c,#0a0f0c)] p-7 md:p-12"><p className="text-xs font-black tracking-[.2em] text-brand">LOWBLOCK GUIDE</p><h1 className="mt-4 text-4xl font-black md:text-6xl">Correct-score football predictions</h1><p className="mt-5 max-w-3xl text-base leading-8 text-white/65">A correct-score prediction forecasts the goals scored by both teams, such as 2–1 or 1–1. LowBlock lets you submit a pick before kick-off and compare your accuracy with the community.</p><div className="mt-10 grid gap-4 md:grid-cols-3"><section className="rounded-2xl border border-white/10 bg-white/[.04] p-5"><h2 className="text-lg font-black">Check the context</h2><p className="mt-3 text-sm leading-7 text-white/60">Review competition, kick-off time, team form, and match status before choosing a score.</p></section><section className="rounded-2xl border border-white/10 bg-white/[.04] p-5"><h2 className="text-lg font-black">Pick before lock</h2><p className="mt-3 text-sm leading-7 text-white/60">Predictions lock when the match starts so every player competes with the same deadline.</p></section><section className="rounded-2xl border border-white/10 bg-white/[.04] p-5"><h2 className="text-lg font-black">Track accuracy</h2><p className="mt-3 text-sm leading-7 text-white/60">Completed matches become part of your prediction record and leaderboard performance.</p></section></div><Link href="/matches" className="mt-9 inline-flex rounded-xl bg-brand px-5 py-3 text-sm font-black text-[#07100b]">Browse football matches</Link></article></main>;
}
