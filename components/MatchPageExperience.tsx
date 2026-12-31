"use client";

import { ChevronRight } from "lucide-react";
import { useLanguage } from "./LanguageProvider";
import { MatchAnalysisContent } from "./MatchAnalytics";
import { PredictionCard } from "./PredictionCard";
import { TeamCrest } from "./TeamCrest";
import { teamName } from "@/lib/football/team-names";

const cleanTeamSlug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

type Props = {
  match: any;
  initial?: { homeGoals: number; awayGoals: number };
  leagueName: string;
  leagueFaName: string;
  leagueCode?: string;
  relatedMatches: any[];
  showIntelligence: boolean;
};

export function MatchPageExperience({match,initial,leagueName,leagueFaName,leagueCode,relatedMatches,showIntelligence}: Props) {
  const {language,t} = useLanguage();
  const fa = language === "fa";
  const home = teamName(language,match.homeTeam.id,match.homeTeam.name,match.provider,match.homeTeam.faName);
  const away = teamName(language,match.awayTeam.id,match.awayTeam.name,match.provider,match.awayTeam.faName);
  const homeHref = "/teams/" + cleanTeamSlug(match.homeTeam.name);
  const awayHref = "/teams/" + cleanTeamSlug(match.awayTeam.name);
  const status = String(match.status ?? "").toUpperCase();
  const finished = status === "FINISHED" || status === "FT";
  const live = !finished && !["SCHEDULED", "POSTPONED", "CANCELLED", "VOID"].includes(status);
  const hasScore = match.homeGoals !== null && match.homeGoals !== undefined && match.awayGoals !== null && match.awayGoals !== undefined;
  const kickoff = new Intl.DateTimeFormat(fa ? "fa-IR" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt));
  const statusLabel = finished ? (fa ? "پایان‌یافته" : "Final") : live ? (fa ? "زنده" : "Live") : (fa ? "به‌زودی" : "Upcoming");

  return (
    <main lang={language} dir={fa ? "rtl" : "ltr"} className="match-detail-arena relative min-h-screen overflow-clip px-3 pb-28 pt-20 sm:px-5 md:pt-24">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_50%_0%,#16372a,transparent_72%)]" />
      <div className="relative mx-auto max-w-[64rem]">
        <section className="match-detail-hero rounded-[1.75rem] border border-white/[.1] bg-[#0b2119]/90 p-4 shadow-2xl shadow-black/20 sm:p-6" aria-labelledby="match-page-title">
          <div className="flex items-center justify-between gap-3 text-[10px] font-black uppercase tracking-[.16em] text-brand sm:text-xs">
            <span>{leagueName}</span>
            <span className={live ? "rounded-full bg-brand/15 px-3 py-1 text-brand" : "text-white/55"}>{statusLabel}</span>
          </div>
          <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
            <a href={homeHref} className="group flex min-w-0 flex-col items-center gap-2 rounded-2xl p-2 text-center transition hover:bg-white/[.05]" aria-label={home + " team profile"}>
              <TeamCrest name={home} logo={match.homeTeam.logoUrl} className="h-14 w-14 object-contain sm:h-20 sm:w-20" />
              <span className="line-clamp-2 text-sm font-black text-white group-hover:text-brand sm:text-base">{home}</span>
              <span className="text-[10px] font-bold text-brand/80">{fa ? "صفحه تیم" : "Team profile"}</span>
            </a>
            <div className="text-center">
              <div className="text-xs font-bold text-white/45">{finished || live ? (fa ? "نتیجه" : "Score") : (fa ? "شروع" : "Kick-off")}</div>
              <div className="mt-1 whitespace-nowrap text-3xl font-black tracking-tight text-white sm:text-4xl">{hasScore ? String(match.homeGoals) + "–" + String(match.awayGoals) : "vs"}</div>
              <div className="mt-2 text-[10px] font-bold leading-4 text-white/55">{kickoff}</div>
            </div>
            <a href={awayHref} className="group flex min-w-0 flex-col items-center gap-2 rounded-2xl p-2 text-center transition hover:bg-white/[.05]" aria-label={away + " team profile"}>
              <TeamCrest name={away} logo={match.awayTeam.logoUrl} className="h-14 w-14 object-contain sm:h-20 sm:w-20" />
              <span className="line-clamp-2 text-sm font-black text-white group-hover:text-brand sm:text-base">{away}</span>
              <span className="text-[10px] font-bold text-brand/80">{fa ? "صفحه تیم" : "Team profile"}</span>
            </a>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs font-bold text-white/60">
            {leagueCode ? <a href={"/leagues/" + leagueCode} className="rounded-full border border-brand/25 bg-brand/[.08] px-3 py-1.5 text-brand hover:bg-brand/[.15]">{leagueName}</a> : <span className="rounded-full border border-white/10 px-3 py-1.5">{leagueName}</span>}
            <span className="rounded-full border border-white/10 px-3 py-1.5">{fa ? "پیش‌بینی نتیجه دقیق" : "Correct-score prediction"}</span>
          </div>
          <h1 id="match-page-title" className="mt-4 text-center text-xl font-black text-white sm:text-2xl">{home} {t("مقابل","vs")} {away} {fa ? "؛ پیش‌بینی فوتبال" : "Football Predictions"}</h1>
          <p className="mx-auto mt-2 max-w-2xl text-center text-xs leading-6 text-white/55 sm:text-sm">
            {finished
              ? (fa ? "نتیجه نهایی " + home + " و " + away + " را بررسی کنید و عملکرد پیش‌بینی‌ها را ببینید." : "Review the final result and prediction performance for " + home + " vs " + away + ".")
              : (fa ? "پیش از شروع مسابقه نتیجه دقیق خود را ثبت کنید و با جامعه LowBlock مقایسه کنید." : "Submit your correct-score prediction before kick-off and compare with the LowBlock community.")}
          </p>
        </section>

        <MatchAnalysisContent matchId={String(match.providerMatchId)} initialMatch={match} showIntelligence={showIntelligence}
          renderPrediction={(current, refresh) => <PredictionCard inline match={current} initial={initial} onPredictionSaved={refresh} />} />
        {relatedMatches.length > 0 && <section className="mt-7">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-white sm:text-base">{t("بیشتر از " + leagueFaName, "More from " + leagueName)}</h2>
            <a href="/matches" className="flex items-center gap-1 text-xs font-bold text-emerald-200 hover:text-white">
              {t("مشاهده همه", "View all")} <ChevronRight size={14} className={fa ? "rotate-180" : ""} />
            </a>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {relatedMatches.map(item => <RelatedMatch key={item.providerMatchId} match={item} language={language} />)}
          </div>
        </section>}
      </div>
    </main>
  );
}

function RelatedMatch({ match, language }: { match: any; language: "fa" | "en" }) {
  const fa = language === "fa";
  const home = teamName(language, match.homeTeam.id, match.homeTeam.name, undefined, match.homeTeam.faName);
  const away = teamName(language, match.awayTeam.id, match.awayTeam.name, undefined, match.awayTeam.faName);
  return <a href={match.href ?? `/matches/${encodeURIComponent(match.providerMatchId)}`} className="group rounded-[1.25rem] border border-white/[.08] bg-white/[.03] p-4 transition hover:-translate-y-0.5 hover:border-brand/35 hover:bg-white/[.06]"><div className="flex items-center justify-between text-[10px] font-bold text-white/35"><span>{new Intl.DateTimeFormat(fa ? "fa-IR" : "en-GB", { day: "numeric", month: "short" }).format(new Date(match.kickoffAt))}</span><ChevronRight size={14} className={`${fa ? "rotate-180" : ""} transition group-hover:text-brand`} /></div><div className="mt-4 flex items-center justify-between gap-3 text-xs font-black"><span className="flex min-w-0 items-center gap-2 truncate"><TeamCrest name={home} logo={match.homeTeam.logoUrl} className="h-6 w-6 shrink-0 object-contain" />{home}</span><span className="text-white/30">{fa ? "مقابل" : "vs"}</span><span className="flex min-w-0 items-center justify-end gap-2 truncate text-right">{away}<TeamCrest name={away} logo={match.awayTeam.logoUrl} className="h-6 w-6 shrink-0 object-contain" /></span></div></a>;
}
