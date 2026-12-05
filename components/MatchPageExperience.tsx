"use client";

import { ChevronRight } from "lucide-react";
import { useLanguage } from "./LanguageProvider";
import { MatchAnalysisContent } from "./MatchAnalytics";
import { PredictionCard } from "./PredictionCard";
import { TeamCrest } from "./TeamCrest";
import { teamName } from "@/lib/football/team-names";

type Props = {
  match: any;
  initial?: { homeGoals: number; awayGoals: number };
  leagueName: string;
  leagueFaName: string;
  relatedMatches: any[];
  showIntelligence: boolean;
};

export function MatchPageExperience({match,initial,leagueName,leagueFaName,relatedMatches,showIntelligence}: Props) {
  const {language,t} = useLanguage();
  const fa = language === "fa";
  const home = teamName(language,match.homeTeam.id,match.homeTeam.name,match.provider,match.homeTeam.faName);
  const away = teamName(language,match.awayTeam.id,match.awayTeam.name,match.provider,match.awayTeam.faName);

  return (
    <main lang={language} dir={fa ? "rtl" : "ltr"} className="relative min-h-screen overflow-clip px-3 pb-28 pt-24 sm:px-5 md:pt-28">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_at_50%_0%,#16372a,transparent_72%)]" />
      <div className="relative mx-auto max-w-[64rem]">
        <h1 className="sr-only">{home} {t("مقابل","vs")} {away}</h1>
        <MatchAnalysisContent matchId={String(match.providerMatchId)} initialMatch={match} showIntelligence={showIntelligence}
          renderPrediction={(current, refresh) => <PredictionCard inline match={current} initial={initial} onPredictionSaved={refresh} />} />
        {relatedMatches.length > 0 && <section className="mt-7">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-white sm:text-base">{t(`بیشتر از ${leagueFaName}`, `More from ${leagueName}`)}</h2>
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
  return <a href={`/matches/${encodeURIComponent(match.providerMatchId)}`} className="group rounded-[1.25rem] border border-white/[.08] bg-white/[.03] p-4 transition hover:-translate-y-0.5 hover:border-brand/35 hover:bg-white/[.06]"><div className="flex items-center justify-between text-[10px] font-bold text-white/35"><span>{new Intl.DateTimeFormat(fa ? "fa-IR" : "en-GB", { day: "numeric", month: "short" }).format(new Date(match.kickoffAt))}</span><ChevronRight size={14} className={`${fa ? "rotate-180" : ""} transition group-hover:text-brand`} /></div><div className="mt-4 flex items-center justify-between gap-3 text-xs font-black"><span className="flex min-w-0 items-center gap-2 truncate"><TeamCrest name={home} logo={match.homeTeam.logoUrl} className="h-6 w-6 shrink-0 object-contain" />{home}</span><span className="text-white/30">{fa ? "مقابل" : "vs"}</span><span className="flex min-w-0 items-center justify-end gap-2 truncate text-right">{away}<TeamCrest name={away} logo={match.awayTeam.logoUrl} className="h-6 w-6 shrink-0 object-contain" /></span></div></a>;
}
