"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { History, Shield, Users, X, Info, BarChart3, ListOrdered, Activity, Swords } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { formatNumber } from "@/lib/text";
import { teamName } from "@/lib/football/team-names";
import { PitchLineup } from "./PitchLineup";
import { TeamCrest } from "./TeamCrest";
import { LocalShortDate } from "@/components/LocalDateTime";
import { MatchStandings, RivalryFormV2, HeadToHead, type Context } from "./MatchDetailPanels";

type H2HMeeting = {
  fixtureId: string;
  date: string;
  homeTeam: { id: number; name: string; faName?: string; logoUrl: string | null };
  awayTeam: { id: number; name: string; faName?: string; logoUrl: string | null };
  homeGoals: number;
  awayGoals: number;
  league: string;
};

type LineupPlayer = {
  id: number;
  name: string;
  shortName?: string;
  number?: string | number;
  position?: string;
};

type LineupsData = {
  confirmed: boolean;
  home: {
    formation?: string;
    players: LineupPlayer[];
    substitutes: LineupPlayer[];
  };
  away: {
    formation?: string;
    players: LineupPlayer[];
    substitutes: LineupPlayer[];
  };
};

export function MatchInsightsPanel({ matchId, initialMatch }: { matchId: string; initialMatch?: any }) {
  const { language, t } = useLanguage();
  const [lineups, setLineups] = useState<LineupsData | null>(null);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [matchData, setMatchData] = useState<any>(null);
  const [h2hData, setH2hData] = useState<H2HMeeting[]>([]);
  const [intelligence, setIntelligence] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<"lineups" | "standings" | "form" | "h2h">("lineups");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    Promise.all([
      fetch(`/api/matches/${encodeURIComponent(matchId)}/analytics${initialMatch?.provider ? "?provider="+encodeURIComponent(initialMatch.provider) : ""}`)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch(`/api/matches/${encodeURIComponent(matchId)}/insights`)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch(`/api/matches/${encodeURIComponent(matchId)}/intelligence${initialMatch?.provider ? "?provider="+encodeURIComponent(initialMatch.provider) : ""}`)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ])
      .then(([analytics, insights, intel]) => {
        if (!mounted) return;
        const intelligenceMatch = intel?.match;
        const analyticsMatch = analytics?.match;
        const mergedMatch = intelligenceMatch || analyticsMatch
          ? {
              ...initialMatch,
              ...analyticsMatch,
              ...intelligenceMatch,
              homeTeam: {
                ...initialMatch?.homeTeam,
                ...analyticsMatch?.homeTeam,
                ...intelligenceMatch?.homeTeam,
              },
              awayTeam: {
                ...initialMatch?.awayTeam,
                ...analyticsMatch?.awayTeam,
                ...intelligenceMatch?.awayTeam,
              },
            }
          : null;
        if (analytics) {
          setMatchData(mergedMatch);
          setLineups(analytics.liveDetails?.lineups ?? null);
          setIncidents(analytics.liveDetails?.incidents ?? []);
        }
        // Match Details and the prediction modal must render from the same
        // live intelligence snapshot. It is fresher than the analytics
        // response and carries the exact lineup/event payload used by the
        // shared PitchLineup component.
        if (intel?.match || intel?.live) {
          setMatchData(mergedMatch);
          setLineups(intel.live?.lineups ?? analytics?.liveDetails?.lineups ?? null);
          setIncidents(intel.live?.incidents ?? analytics?.liveDetails?.incidents ?? []);
        }
        if (insights && Array.isArray(insights.h2h)) {
          setH2hData(insights.h2h);
        }
        if (intel) setIntelligence(intel);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [matchId, initialMatch?.provider]);

  const n = (value: number) => formatNumber(value, language);

  if (loading) return <InsightsSkeleton />;

  const hasLineups = Boolean(
    lineups &&
      (lineups.home?.players?.length > 0 || lineups.away?.players?.length > 0),
  );
  const context: Context = { language, t, home: matchData?.homeTeam ?? initialMatch?.homeTeam ?? {}, away: matchData?.awayTeam ?? initialMatch?.awayTeam ?? {} };
  const tabs = [
    { id: "lineups", label: t("ترکیب", "Lineups"), hint: t("بازیکنان", "Players"), icon: Users, tone: "from-emerald-400 to-teal-300" },
    { id: "standings", label: t("جدول", "Standings"), hint: t("رتبه‌ها", "Table"), icon: ListOrdered, tone: "from-sky-400 to-cyan-300" },
    { id: "form", label: t("فرم", "Form"), hint: t("آخرین بازی‌ها", "Recent games"), icon: Activity, tone: "from-amber-300 to-orange-300" },
    { id: "h2h", label: t("تقابل", "Head-to-head"), hint: t("رویارویی", "Rivalry"), icon: Swords, tone: "from-fuchsia-300 to-violet-300" },
  ] as const;
  const localForm = intelligence?.historical?.local?.form;
  const providerForm = intelligence?.historical?.providerHistory?.form;
  const formSide = (providerSide: any, localSide: any[] | undefined) => {
    const hasProviderData = Boolean(providerSide?.fixtures?.length || providerSide?.results?.length);
    if (hasProviderData) return providerSide;
    const fixtures = localSide ?? [];
    return { fixtures, results: fixtures.map((item: any) => item.result), position: null };
  };
  const form = {
    home: formSide(providerForm?.home, localForm?.home),
    away: formSide(providerForm?.away, localForm?.away),
  };
  const standings = intelligence?.historical?.standingsVerified ? intelligence.historical.standings ?? [] : [];

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      className="space-y-4 overflow-hidden"
    >
      <nav
        className="relative overflow-x-auto rounded-[1.35rem] border border-white/[.1] bg-[#07120d] p-1.5 shadow-[0_14px_38px_rgba(0,0,0,.2)]"
        aria-label={t("اطلاعات مسابقه", "Match information")}
      >
        <div className="grid min-w-[31rem] grid-cols-4 gap-1">
          {tabs.map(({ id, label, hint, icon: Icon, tone }, index) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-pressed={selected}
                className={`group relative min-w-0 overflow-hidden rounded-xl px-2 py-2.5 text-start transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/80 ${selected ? "bg-white/[.1] text-white shadow-[0_8px_24px_rgba(0,0,0,.22)]" : "text-white/50 hover:bg-white/[.055] hover:text-white/90"}`}
              >
                <span className={`absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r ${tone} transition-opacity ${selected ? "opacity-100" : "opacity-0 group-hover:opacity-70"}`} />
                <span className="flex items-center gap-2">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border transition ${selected ? "border-white/20 bg-white/[.12]" : "border-white/[.08] bg-black/10"}`}>
                    <Icon size={15} strokeWidth={2.2} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[11px] font-black leading-4 sm:text-xs">{label}</span>
                    <span className={`block truncate text-[9px] font-medium leading-3 ${selected ? "text-white/55" : "text-white/30"}`}>{hint}</span>
                  </span>
                  <span className={`ms-auto hidden h-5 min-w-5 place-items-center rounded-full text-[9px] font-black sm:grid ${selected ? "bg-brand text-[#06110b]" : "bg-white/[.07] text-white/35"}`}>{index + 1}</span>
                </span>
                <span className={`absolute bottom-0 start-3 end-3 h-0.5 rounded-full bg-brand transition-transform duration-200 ${selected ? "scale-x-100" : "scale-x-0"}`} />
              </button>
            );
          })}
        </div>
      </nav>
      {activeTab === "lineups" && hasLineups && matchData ? (
        <PitchLineup
          lineups={lineups!}
          match={matchData}
          language={language}
          t={t}
          incidents={incidents}
        />
      ) : activeTab === "lineups" ? (
        <div className="rounded-2xl border border-dashed border-[#1a382d] bg-[#07100c]/60 p-5 text-center">
          <Users className="mx-auto mb-2 text-brand/70" size={24} />
          <h4 className="text-xs font-bold text-white mb-1">
            {t("ترکیب رسمی تیم‌ها", "Official Match Lineups")}
          </h4>
          <p className="text-[11px] text-white/50">
            {t(
              "ترکیب تیم‌ها معمولاً ۱ ساعت پیش از شروع مسابقه اعلام می‌شود.",
              "Official lineups are usually announced ~1 hour before kickoff.",
            )}
          </p>
        </div>
      ) : activeTab === "standings" ? <MatchStandings rows={standings} updatedAt={intelligence?.historical?.standingsUpdatedAt} standingType={intelligence?.historical?.standingType} ctx={context} />
        : activeTab === "form" ? <RivalryFormV2 form={form} ctx={context} />
        : <HeadToHead duel={intelligence?.historical?.providerHistory?.duel} meetings={intelligence?.historical?.local?.h2h ?? h2hData} ctx={context} />}
    </motion.div>
  );
}

function LineupsCard({
  lineups,
  match,
  language,
  t,
}: {
  lineups: LineupsData;
  match: any;
  language: "fa" | "en";
  t: (fa: string, en: string) => string;
}) {
  const [side, setSide] = useState<"home" | "away">("home");
  const homeName = teamName(language, match.homeTeam?.id, match.homeTeam?.name, undefined, match.homeTeam?.faName);
  const awayName = teamName(language, match.awayTeam?.id, match.awayTeam?.name, undefined, match.awayTeam?.faName);
  const activeLineup = side === "home" ? lineups.home : lineups.away;

  return (
    <div className="rounded-2xl border border-[#1a382d] bg-[#07100c] p-4 shadow-lg space-y-3">
      <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
        <div className="flex items-center gap-2">
          <Shield size={16} className="text-brand" />
          <span className="text-xs font-black text-white">
            {t("ترکیب تایید شده", "Confirmed Lineup")}
          </span>
        </div>
        {activeLineup.formation && (
          <span className="text-[10px] font-bold text-brand bg-brand/10 border border-brand/20 px-2 py-0.5 rounded-full">
            {activeLineup.formation}
          </span>
        )}
      </div>

      {/* Team Tabs */}
      <div className="flex rounded-xl border border-white/10 bg-black/40 p-1">
        <button
          type="button"
          onClick={() => setSide("home")}
          className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${
            side === "home"
              ? "bg-brand text-black shadow"
              : "text-white/50 hover:text-white"
          }`}
        >
          {homeName}
        </button>
        <button
          type="button"
          onClick={() => setSide("away")}
          className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${
            side === "away"
              ? "bg-brand text-black shadow"
              : "text-white/50 hover:text-white"
          }`}
        >
          {awayName}
        </button>
      </div>

      {/* Starting XI */}
      <div className="space-y-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-brand block px-1">
          {t("ترکیب اصلی", "Starting XI")}
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {activeLineup.players.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-2.5 rounded-xl border border-white/[0.04] bg-white/[0.02] p-2 hover:bg-white/[0.04] transition-colors"
            >
              <div className="relative flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-full border border-brand/40 bg-[#0a1a12] text-xs font-black text-brand">
                {p.id && String(p.id) !== "0" ? (
                  <img
                    src={`/api/player-image/${p.id}`}
                    alt=""
                    className="h-full w-full object-cover object-top"
                    onError={(e) => {
                      (e.currentTarget as HTMLElement).style.display = "none";
                    }}
                  />
                ) : null}
                <span>{p.number || p.name?.[0]?.toUpperCase() || "-"}</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-white">
                  {p.shortName || p.name}
                </p>
                <p className="text-[9px] font-semibold text-white/40">
                  {p.position || "FWD"}
                </p>
              </div>
              {p.number && (
                <span className="px-1 text-xs font-black text-white/30">
                  #{p.number}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Substitutes */}
      {activeLineup.substitutes?.length > 0 && (
        <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-white/40 block px-1">
            {t("بازیکنان تعویضی", "Substitutes")}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {activeLineup.substitutes.map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1 rounded-lg border border-white/5 bg-white/[0.02] px-2 py-1 text-[11px] text-white/70"
              >
                {s.number && (
                  <strong className="text-brand font-black text-[10px]">
                    #{s.number}
                  </strong>
                )}
                <span className="truncate max-w-[120px]">{s.shortName || s.name}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function H2HCard({
  data,
  homeTeamId,
  awayTeamId,
  language,
  n,
  t,
}: {
  data: H2HMeeting[];
  homeTeamId: number | null;
  awayTeamId: number | null;
  language: "fa" | "en";
  n: (value: number) => string;
  t: (fa: string, en: string) => string;
}) {
  const summary = data.reduce(
    (acc, item) => {
      if (item.homeGoals === item.awayGoals) {
        acc.draw++;
        return acc;
      }
      const homeWon =
        homeTeamId === item.homeTeam.id
          ? item.homeGoals > item.awayGoals
          : homeTeamId === item.awayTeam.id
            ? item.awayGoals > item.homeGoals
            : false;
      const awayWon =
        awayTeamId === item.homeTeam.id
          ? item.homeGoals > item.awayGoals
          : awayTeamId === item.awayTeam.id
            ? item.awayGoals > item.homeGoals
            : false;
      if (homeWon) acc.home++;
      else if (awayWon) acc.away++;
      return acc;
    },
    { home: 0, draw: 0, away: 0 },
  );

  return (
    <section className="overflow-hidden rounded-[1.35rem] border border-brand/20 bg-[radial-gradient(circle_at_90%_0%,rgba(32,184,121,.16),transparent_45%),rgba(0,0,0,.16)]">
      <div className="flex items-center gap-3 border-b border-white/[.07] p-3.5">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand/15 text-brand">
          <History size={19} />
        </span>
        <div>
          <h3 className="text-sm font-black">
            {t("پنج رویارویی آخر", "LAST FIVE MEETINGS")}
          </h3>
          <p className="mt-1 text-[9px] text-[var(--muted)]">
            {t("سابقه مستقیم دو تیم", "Direct history between the teams")}
          </p>
        </div>
        <span className="ms-auto text-[10px] font-black text-[var(--muted)]">
          {n(data.length)} {t("بازی", "matches")}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 p-3 text-center">
        <div className="rounded-xl bg-brand/10 p-2">
          <b className="block text-lg text-brand">{n(summary.home)}</b>
          <small className="text-[9px] text-[var(--muted)]">
            {t("برد میزبان", "Home wins")}
          </small>
        </div>
        <div className="rounded-xl bg-white/[.04] p-2">
          <b className="block text-lg">{n(summary.draw)}</b>
          <small className="text-[9px] text-[var(--muted)]">
            {t("مساوی", "Draws")}
          </small>
        </div>
        <div className="rounded-xl bg-red-400/10 p-2">
          <b className="block text-lg text-red-300">{n(summary.away)}</b>
          <small className="text-[9px] text-[var(--muted)]">
            {t("برد مهمان", "Away wins")}
          </small>
        </div>
      </div>
      <div className="px-4 pb-3">
        {data.length ? (
          data.map((item) => (
            <div
              key={item.fixtureId}
              className="flex items-center gap-2 border-t border-white/[.05] py-2.5"
            >
              <TeamCrest
                name={item.homeTeam.name}
                logo={item.homeTeam.logoUrl}
                className="h-7 w-7 shrink-0"
              />
              <span className="min-w-0 flex-1 truncate text-[11px] font-bold">
                {teamName(language, item.homeTeam.id, item.homeTeam.name, undefined, item.homeTeam.faName)}
              </span>
              <b className="shrink-0 rounded-lg border border-white/10 bg-black/20 px-2.5 py-1.5 text-[11px]">
                {n(item.homeGoals)} - {n(item.awayGoals)}
              </b>
              <span className="min-w-0 flex-1 truncate text-end text-[11px] font-bold">
                {teamName(language, item.awayTeam.id, item.awayTeam.name, undefined, item.awayTeam.faName)}
              </span>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/[.05] p-1">
                <TeamCrest
                  name={item.awayTeam.name}
                  logo={item.awayTeam.logoUrl}
                />
              </span>
              <time className="hidden w-16 text-end text-[9px] text-[var(--muted)] sm:block">
                <LocalShortDate
                  value={item.date}
                  locale={language === "fa" ? "fa-IR" : "en-GB"}
                />
              </time>
            </div>
          ))
        ) : (
          <p className="p-4 text-center text-xs text-[var(--muted)]">
            {t(
              "سابقه رودررو موجود نیست.",
              "No head-to-head history available.",
            )}
          </p>
        )}
      </div>
    </section>
  );
}

function InsightsSkeleton() {
  return (
    <div className="space-y-3">
      <div className="h-16 animate-pulse rounded-[1.35rem] bg-white/[.06]" />
      <div className="h-44 animate-pulse rounded-[1.35rem] bg-white/[.06]" />
    </div>
  );
}
