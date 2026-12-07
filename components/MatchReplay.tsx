"use client";

import { useEffect, useMemo, useState } from "react";
import { FastForward, Pause, Play, RotateCcw, Tv } from "lucide-react";
import { TeamCrest } from "./TeamCrest";
import clsx from "clsx";
import { teamName } from "@/lib/football/team-names";
import { formatNumber } from "@/lib/text";
import type { LiveIncident } from "@/lib/football/sportsapi/matchMonitor";

type ReplayProps = {
  match: any;
  incidents: LiveIncident[];
  eventsVerified?: boolean;
  language: "fa" | "en";
  t: (fa: string, en: string) => string;
};

export function MatchReplay({ match, incidents, eventsVerified = true, language, t }: ReplayProps) {
  const [playing, setPlaying] = useState(false);
  const [minute, setMinute] = useState(0);
  const [fast, setFast] = useState(false);
  const sorted = useMemo(() => incidents.filter(event => Number.isFinite(event.time))
    .sort((a,b) => a.time - b.time || (a.addedTime ?? 0) - (b.addedTime ?? 0)), [incidents]);
  const end = match.status === "AET" ? 120 : 90;
  const maxMinute = Math.max(end, ...sorted.map(event => event.time));
  const active = sorted.filter(event => event.time === minute && (minute > 0 || !event.isPenaltyShootout));
  const lastScore = sorted.findLast(event => event.time <= minute && !event.isPenaltyShootout && event.score)?.score;
  const score = minute >= maxMinute && match.homeGoals != null && match.awayGoals != null
    ? {home: match.homeGoals, away: match.awayGoals} : lastScore ?? {home: 0, away: 0};

  useEffect(() => {
    if (!eventsVerified || !playing || minute >= maxMinute) return;
    const timer = setTimeout(() => {
      setMinute(minute + 1);
      if (minute + 1 >= maxMinute) setPlaying(false);
    }, active.length ? (fast ? 850 : 2200) : (fast ? 130 : 300));
    return () => clearTimeout(timer);
  }, [eventsVerified, playing, minute, maxMinute, active.length, fast]);

  const homeName = teamName(language,match.homeTeam.id,match.homeTeam.name,match.provider,match.homeTeam.faName);
  const awayName = teamName(language,match.awayTeam.id,match.awayTeam.name,match.provider,match.awayTeam.faName);
  const n = (value: number) => formatNumber(value,language);
  const markerMinutes = [...new Set(sorted.filter(event => event.type === "goal" && event.time > 0 && !event.isPenaltyShootout).map(event => event.time))];
  const control = "grid size-10 shrink-0 place-items-center rounded-full border border-white/15 bg-white/5 text-white hover:bg-white/10";

  if (!eventsVerified) return <div role="status" className="rounded-2xl border border-white/10 bg-white/[.025] p-8 text-center text-sm leading-7 text-white/65">{t("بازپخش پس از تکمیل رویدادهای مسابقه آماده می‌شود.", "Replay will be ready once the match events have been verified.")}</div>;
  return <section className="overflow-hidden rounded-[1.4rem] border border-white/10 bg-[#111b20]">
    <div className="flex items-center justify-between gap-2 px-4 py-3">
      <h3 className="flex items-center gap-2 text-sm font-bold"><Tv size={16} className="text-emerald-300" />{t("بازپخش رویدادها", "Event replay")}</h3>
      <bdi dir="ltr" className="rounded-full bg-emerald-300/10 px-2.5 py-1 text-[11px] font-bold text-emerald-200">{n(minute)}′</bdi>
    </div>

    <div className="relative isolate min-h-64 bg-[#0a2017] px-3 py-4 sm:min-h-80 sm:px-5">
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(#081219cd,#08121965_55%,#081219ed),url('/images/lineup-stadium.webp')] bg-cover bg-center" />
      <div dir="ltr" className="mx-auto grid max-w-md grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-center">
        <div className="flex min-w-0 flex-col items-center gap-1"><TeamCrest name={homeName} logo={match.homeTeam.logoUrl || match.homeTeam.logo} className="!size-8" /><bdi className="max-w-full break-words text-[11px] font-semibold">{homeName}</bdi></div>
        <strong className="rounded-lg border border-white/15 bg-black/55 px-3 py-1 text-xl font-black tabular-nums sm:px-5 sm:text-2xl">{n(score.home)} – {n(score.away)}</strong>
        <div className="flex min-w-0 flex-col items-center gap-1"><TeamCrest name={awayName} logo={match.awayTeam.logoUrl || match.awayTeam.logo} className="!size-8" /><bdi className="max-w-full break-words text-[11px] font-semibold">{awayName}</bdi></div>
      </div>
      <div className="mx-auto mt-3 grid min-h-40 w-full max-w-md content-center gap-2">
        {active.length ? active.map(event => <EventOverlay key={event.id} event={event} match={match} language={language} t={t} />)
          : <p className="mx-auto rounded-full border border-white/10 bg-black/45 px-3 py-1.5 text-center text-xs text-white/85">
            {minute >= maxMinute ? t("پایان مسابقه","Full time") : minute === 0 ? t("بازپخش از سوت آغاز","Replay from kickoff") : t("بدون رویداد ثبت‌شده در این دقیقه","No recorded incident at this minute")}
          </p>}
      </div>
    </div>

    <div className="space-y-3 border-t border-white/10 px-4 py-3 sm:px-5">
      <div dir="ltr" className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-1 top-1/2">
          {markerMinutes.map(mark => <span key={mark} className="absolute -top-1 size-2 -translate-x-1/2 rounded-full bg-white ring-2 ring-[#101b20]" style={{left: mark/maxMinute*100 + "%"}} />)}
        </div>
        <input type="range" min={0} max={maxMinute} value={minute}
          aria-label={t("دقیقه بازپخش","Replay minute")} aria-valuetext={n(minute) + "′"}
          onChange={event => { setPlaying(false); setMinute(Number(event.target.value)); }}
          className="block h-6 w-full cursor-pointer accent-[#63f58a]" />
        <div className="flex justify-between text-[10px] text-white/55"><span>{n(0)}′</span><span>{n(maxMinute)}′</span></div>
      </div>
      <div className="flex items-center justify-center gap-3">
        <button type="button" aria-label={t("بازپخش از ابتدا","Restart replay")} onClick={() => {setMinute(0);setPlaying(true);}} className={control}><RotateCcw size={17} /></button>
        <button type="button" aria-label={playing ? t("توقف بازپخش","Pause replay") : t("پخش","Play replay")}
          onClick={() => {if (minute >= maxMinute) setMinute(0);setPlaying(!playing);}}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-[#63f58a] text-[#08150d] hover:bg-[#87ffa4]">
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <button type="button" aria-label={t("سرعت دوبرابر","Double playback speed")} aria-pressed={fast} onClick={() => setFast(v=>!v)}
          className={control + (fast ? " border-emerald-300/50 text-emerald-200" : "")}><FastForward size={17} /></button>
      </div>
    </div>
  </section>;
}

function EventOverlay({ event, match, language, t }: { event: any, match: any, language: string, t: any }) {
  const isHome = event.isHome;
  const team = isHome === true ? match.homeTeam : isHome === false ? match.awayTeam : null;
  const teamTitle = team ? teamName(language as ReplayProps["language"],team.id,team.name,match.provider,team.faName) : "";
  const teamLogo = team?.logoUrl || team?.logo;

  if (event.type === "period") {
    let label = event.detail;
    const d = String(event.detail || "").toLowerCase();
    if (d.includes("ft") || d.includes("ended") || d.includes("full time")) {
      label = language === "fa" ? "پایان بازی" : "Full Time";
    } else if (d.includes("ht") || d.includes("halftime") || d.includes("half time")) {
      label = language === "fa" ? "پایان نیمه اول" : "Half Time";
    }
    return (
      <div className="text-center w-full px-6 py-4 bg-white/5 border border-white/10 rounded-2xl backdrop-blur-md">
        <h3 className="text-lg font-black text-white sm:text-2xl">{label}</h3>
      </div>
    );
  }

  if (event.type === "goal") {
    return (
      <div className="text-center w-full px-6 py-4">
        <span aria-hidden="true" className="mb-1 block text-2xl">⚽</span>
        <div className="inline-flex items-center gap-2 bg-emerald-500/20 border border-emerald-500/40 rounded-full px-4 py-1.5 mb-4 shadow-[0_0_20px_rgba(16,185,129,0.3)]">
          <span className="text-emerald-400 font-black text-sm uppercase tracking-widest">{t("گل", "GOAL!")}</span>
          <span className="text-white/60 text-xs">|</span>
          <TeamCrest name={teamTitle} logo={teamLogo} className="w-4 h-4" />
          <span className="text-white font-bold text-xs">{teamTitle}</span>
        </div>
        <div className="flex items-center justify-center gap-3">
          {event.playerImage && (
            <img alt="" src={event.playerImage} className="w-12 h-12 rounded-full border-2 border-emerald-500 bg-black/40 object-cover" />
          )}
          <div className="text-left">
            <h3 className="break-words text-lg font-black text-white sm:text-2xl">{event.playerName || t("بازیکن", "Player")}</h3>
            {event.assistName && (
              <p className="text-white/50 text-xs font-bold">
                {t("پاس گل:", "Assist:")} <span className="text-emerald-400">{event.assistName}</span>
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (event.type === "card") {
    const isRed = event.cardType === "red" || event.cardType === "yellow_red";
    return (
      <div className="flex items-center gap-4 bg-black/40 border border-white/10 rounded-2xl p-4 w-full">
        <div className={clsx(
          "w-10 h-14 rounded-sm shadow-[0_5px_15px_rgba(0,0,0,0.5)] border border-white/20 flex-shrink-0",
          isRed ? "bg-gradient-to-br from-red-500 to-red-700 shadow-[0_0_20px_rgba(239,68,68,0.3)]" : "bg-gradient-to-br from-amber-400 to-amber-600 shadow-[0_0_20px_rgba(245,158,11,0.3)]"
        )} />
        <div className="flex-1 text-left">
          <div className="flex items-center gap-1.5 mb-1">
            <TeamCrest name={teamTitle} logo={teamLogo} className="w-3.5 h-3.5" />
            <span className="text-white/50 text-[10px] font-bold">{teamTitle}</span>
          </div>
          <h3 className="text-xl font-black text-white">{event.playerName}</h3>
          <p className={clsx("text-xs font-bold", isRed ? "text-red-400" : "text-amber-400")}>
            {isRed ? (language === "fa" ? "کارت قرمز" : "RED CARD") : (language === "fa" ? "کارت زرد" : "YELLOW CARD")}
          </p>
        </div>
      </div>
    );
  }

  if (event.type === "var") {
    return (
      <div className="flex flex-col items-center p-4 bg-violet-900/20 border border-violet-500/30 rounded-2xl w-full">
        <div className="flex items-center gap-2 mb-2">
          <Tv className="text-violet-400" size={24} />
          <h3 className="text-xl font-black text-violet-300 uppercase tracking-widest">VAR</h3>
        </div>
        <p className="text-white/80 font-bold text-center text-sm">{event.detail || t("بررسی تصمیم داور","Decision review")}</p>
      </div>
    );
  }

  if (event.type === "substitution") {
    return (
      <div className="bg-black/60 border border-white/10 rounded-2xl p-3 w-full flex items-center justify-between">
        <div className="flex items-center gap-3 w-[45%]">
          <div className="w-6 h-6 rounded-full bg-emerald-500/20 flex items-center justify-center flex-shrink-0">
            <span className="text-emerald-400 text-xs font-black">↑</span>
          </div>
          <div className="min-w-0">
            <span className="text-[9px] text-emerald-400 font-bold uppercase block leading-none">{t("ورود","IN")}</span>
            <span className="text-white font-bold text-sm truncate block">{event.playerInName}</span>
          </div>
        </div>
        
        <div className="flex flex-col items-center px-2">
          <TeamCrest name={teamTitle} logo={teamLogo} className="w-5 h-5 mb-1" />
          <span className="text-[8px] text-white/30 font-mono tracking-widest">{t("تعویض","SUB")}</span>
        </div>

        <div className="flex items-center justify-end gap-3 w-[45%] text-right">
          <div className="min-w-0">
            <span className="text-[9px] text-rose-400 font-bold uppercase block leading-none">{t("خروج","OUT")}</span>
            <span className="text-white/60 font-bold text-sm truncate block">{event.playerOutName}</span>
          </div>
          <div className="w-6 h-6 rounded-full bg-rose-500/20 flex items-center justify-center flex-shrink-0">
            <span className="text-rose-400 text-xs font-black">↓</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="text-center p-4 bg-white/5 rounded-2xl border border-white/10 w-full">
      <div className="inline-flex items-center gap-1.5 mb-2">
        <TeamCrest name={teamTitle} logo={teamLogo} className="w-4 h-4" />
        <span className="text-white/60 font-bold text-[10px]">{teamTitle}</span>
      </div>
      <h3 className="text-lg font-bold text-white leading-tight">{event.playerName || event.detail}</h3>
      <p className="text-white/40 text-[10px] uppercase tracking-widest mt-1">{event.type}</p>
    </div>
  );
}
