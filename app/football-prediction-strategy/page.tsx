import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Football Prediction Strategy Guide",
  description: "Practical, responsible ideas for making better football predictions with competition, form, timing, and score context.",
  alternates: { canonical: "/football-prediction-strategy" },
};

export default function FootballPredictionStrategyPage() {
  return <main className="min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32"><article className="mx-auto max-w-4xl rounded-[2rem] border border-white/10 bg-white/[.03] p-7 md:p-12"><p className="text-xs font-black tracking-[.2em] text-brand">LOWBLOCK STRATEGY</p><h1 className="mt-4 text-4xl font-black md:text-6xl">A thoughtful football prediction strategy</h1><p className="mt-5 max-w-3xl text-base leading-8 text-white/65">There is no guaranteed football prediction. A useful process is to combine current information with disciplined choices, then measure results over many matches instead of judging one pick.</p><div className="mt-10 space-y-5"><section className="rounded-2xl border border-white/10 p-5"><h2 className="text-2xl font-black">1. Start with the competition</h2><p className="mt-3 leading-8 text-white/60">Competition context affects rotation, motivation, and schedule pressure. Open the relevant LowBlock league page to see the fixture context.</p></section><section className="rounded-2xl border border-white/10 p-5"><h2 className="text-2xl font-black">2. Separate evidence from certainty</h2><p className="mt-3 leading-8 text-white/60">Recent results and team context can inform a pick, but they cannot guarantee the final score. Keep predictions as entertainment and never risk money you cannot afford to lose.</p></section><section className="rounded-2xl border border-white/10 p-5"><h2 className="text-2xl font-black">3. Review the record</h2><p className="mt-3 leading-8 text-white/60">Use completed match pages and leaderboards to understand long-term accuracy, not just one successful or unsuccessful prediction.</p></section></div><Link href="/how-scoring-works" className="mt-9 inline-flex rounded-xl bg-brand px-5 py-3 text-sm font-black text-[#07100b]">Learn the scoring system</Link></article></main>;
}
