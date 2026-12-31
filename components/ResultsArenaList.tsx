"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { ArrowUpLeft, CalendarDays } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { TeamCrest } from "@/components/TeamCrest";
import { teamName } from "@/lib/football/team-names";

type ResultMatch = {
  providerMatchId: string;
  publicMatchId?: number | null;
  kickoffAt: string | Date;
  leagueCode: string;
  homeGoals: number | null;
  awayGoals: number | null;
  homeTeam: { id: number; name: string; faName?: string; logoUrl: string | null };
  awayTeam: { id: number; name: string; faName?: string; logoUrl: string | null };
};

const DESKTOP_QUERY = "(min-width: 1200px)";
function subscribeDesktop(onChange: () => void) {
  const media = window.matchMedia(DESKTOP_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
function getDesktopSnapshot() {
  return window.matchMedia(DESKTOP_QUERY).matches;
}
function getDesktopServerSnapshot() {
  return false;
}

export function ResultsArenaList({
  matches,
  leagueNames,
}: {
  matches: ResultMatch[];
  leagueNames: Record<string, string>;
}) {
  const desktop = useSyncExternalStore(subscribeDesktop, getDesktopSnapshot, getDesktopServerSnapshot);
  const { language, t } = useLanguage();
  if (!desktop) return null;
  return (
    <div className="results-arena-list" aria-label={t("نتایج مسابقه‌ها", "Match results")}>
      <div className="results-arena-head" aria-hidden="true">
        <span>{t("رقابت", "Competition")}</span>
        <span>{t("مسابقه", "Fixture")}</span>
        <span>{t("نتیجه", "Final score")}</span>
        <span>{t("تاریخ", "Date")}</span>
        <span>{t("جزئیات", "Review")}</span>
      </div>
      {matches.map((match) => {
        const home = teamName(language, match.homeTeam.id, match.homeTeam.name, undefined, match.homeTeam.faName);
        const away = teamName(language, match.awayTeam.id, match.awayTeam.name, undefined, match.awayTeam.faName);
        const date = new Intl.DateTimeFormat(language === "fa" ? "fa-IR" : "en-GB", {
          day: "numeric", month: "short", timeZone: "Asia/Tehran",
        }).format(new Date(match.kickoffAt));
        return (
          <Link className="results-arena-row" key={match.providerMatchId} href={`/matches/${encodeURIComponent(match.providerMatchId)}`}>
            <span className="results-arena-league">{leagueNames[match.leagueCode] ?? match.leagueCode}</span>
            <span className="results-arena-fixture">
              <span><TeamCrest name={home} logo={match.homeTeam.logoUrl} />{home}</span>
              <i>—</i>
              <span>{away}<TeamCrest name={away} logo={match.awayTeam.logoUrl} /></span>
            </span>
            <bdi className="results-arena-score">{match.homeGoals ?? "—"}<i>:</i>{match.awayGoals ?? "—"}</bdi>
            <span className="results-arena-date"><CalendarDays size={14} />{date}</span>
            <span className="results-arena-open"><span>{t("بررسی مسابقه", "Match review")}</span><ArrowUpLeft size={16} /></span>
          </Link>
        );
      })}
    </div>
  );
}
