"use client";

import { useState } from "react";
import { Activity, ArrowDown, ArrowUp, ArrowUpDown, BarChart3, CircleDot, Clock3, Flag, Square, Swords, Trophy, Tv, type LucideIcon } from "lucide-react";
import { TeamCrest } from "./TeamCrest";
import { PlayerPortrait } from "./PlayerPortrait";
import { formatNumber } from "@/lib/text";
import { teamName } from "@/lib/football/team-names";
import { comparisonShares } from "@/lib/football/intelligence/presentation";
import { matchStatLabel } from "@/lib/football/intelligence/stat-labels";
import { getLeague } from "@/lib/football/leagues";
import type { LiveIncident, LiveStatGroup, LiveStatItem } from "@/lib/football/sportsapi/matchMonitor";
import type { MatchIntel } from "./MatchIntelligence";

type Lang = "fa" | "en";
type Translate = (fa: string, en: string) => string;
type Team = { id?: number; name?: string; faName?: string; logo?: string | null; logoUrl?: string | null };
export type Context = { language: Lang; t: Translate; home: Team; away: Team };
const panel = "min-w-0 overflow-hidden rounded-[1.25rem] border border-white/10 bg-[#111b20]";
const colours = ["#76eaa5", "#9ac7fb"];

export function num(value: unknown, language: Lang): string {
  if (typeof value === "number" && Number.isFinite(value)) return formatNumber(value, language, {maximumFractionDigits: 2});
  if (typeof value !== "string" || !value.trim()) return "–";
  return language === "fa" ? value.replace(/[0-9]/g, digit => formatNumber(Number(digit), language)).replace(/%/g, "٪") : value;
}

export function name(team: Team, language: Lang) {
  return teamName(language, team?.id ?? 0, team?.name || "", "sportsapi", team?.faName) || "–";
}

export function date(value: string | Date | undefined, language: Lang, withTime = false) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return "";
  return new Intl.DateTimeFormat(language === "fa" ? "fa-IR" : "en-GB", {
    day: "numeric", month: "short", ...(withTime ? {hour: "2-digit", minute: "2-digit"} as const : {}),
  }).format(new Date(value));
}

function Crest({team, language}: {team: Team; language: Lang}) {
  return <span aria-hidden="true" className="shrink-0">
    <TeamCrest name={name(team,language)} logo={team.logoUrl || team.logo} className="!size-7 object-contain" />
  </span>;
}

export function Empty({icon: Icon, title, description}: {icon: LucideIcon; title: string; description?: string}) {
  return <div className={panel + " bg-[radial-gradient(ellipse_at_50%_0%,#1e322a,transparent_72%)] px-4 py-8 text-center sm:py-12"}>
    <span className="mx-auto grid size-11 place-items-center rounded-full border border-emerald-300/20 bg-emerald-300/[.07] text-emerald-200"><Icon size={20} /></span>
    <h3 className="mt-3 text-sm font-bold">{title}</h3>
    {description && <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-white/65">{description}</p>}
  </div>;
}

function Title({icon: Icon, children}: {icon: LucideIcon; children: string}) {
  return <h3 className="flex items-center gap-2 text-sm font-bold sm:text-base"><Icon size={18} className="shrink-0 text-emerald-300" />{children}</h3>;
}

function TeamName({team, language}: {team: Team; language: Lang}) {
  return <span className="flex min-w-0 items-center gap-2"><Crest team={team} language={language} /><bdi className="min-w-0 break-words">{name(team,language)}</bdi></span>;
}

function SplitBar({shares, colours: tint = colours}: {shares: number[]; colours?: string[]}) {
  return <div dir="ltr" aria-hidden="true" className="flex h-1.5 overflow-hidden rounded-full bg-white/10">
    {shares.map((share, i) => <span key={i} style={{width: share + "%", backgroundColor: tint[i]}} />)}
  </div>;
}

export function MatchStats({groups, ctx}: {groups: LiveStatGroup[]; ctx: Context}) {
  const valid = groups.filter(group => group?.items?.length);
  if (!valid.length) return <Empty icon={BarChart3} title={ctx.t("آمار مسابقه در دسترس نیست","Statistics not available yet")} />;
  const { t, language } = ctx;

  function statRow(item: LiveStatItem, key: number) {
    const shares = comparisonShares(item.homeValue ?? item.home, item.awayValue ?? item.away);
    return <li key={key} className="space-y-2 border-t border-white/[.07] px-3 py-3 sm:px-4">
      <div dir="ltr" className="grid grid-cols-[minmax(2rem,1fr)_minmax(0,3fr)_minmax(2rem,1fr)] items-center gap-2 text-center">
        <bdi className="text-start text-sm font-black tabular-nums text-[#76eaa5]">{num(item.home ?? item.homeValue,language)}</bdi>
        <bdi className="break-words text-xs font-medium leading-4 text-white/75">{matchStatLabel(item.name,language)}</bdi>
        <bdi className="text-end text-sm font-black tabular-nums text-[#9ac7fb]">{num(item.away ?? item.awayValue,language)}</bdi>
      </div>
      {shares && <SplitBar shares={shares} />}
    </li>;
  }

  return <div className="space-y-3">
    <div className={panel + " bg-[linear-gradient(115deg,#18332a,#121e2c)] px-3 py-3 sm:px-4"}>
      <Title icon={BarChart3}>{t("آمار مسابقه", "Match statistics")}</Title>
      <div dir="ltr" className="mt-3 grid grid-cols-2 gap-3 text-xs font-bold">
        <div className="text-[#76eaa5]"><TeamName team={ctx.home} language={language} /></div>
        <div className="flex justify-end text-right text-[#9ac7fb]"><TeamName team={ctx.away} language={language} /></div>
      </div>
    </div>
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {valid.map((group,i) => <section key={i} className={panel}>
        <h4 className="bg-white/[.04] px-3 py-2.5 text-xs font-bold text-emerald-200 sm:px-4">{matchStatLabel(group.groupName || "Statistics",language)}</h4>
        <ul>{group.items.map(statRow)}</ul>
      </section>)}
    </div>
  </div>;
}

function incidentTitle(event: LiveIncident, t: Translate) {
  const detail = event.detail?.toLowerCase() ?? "";
  switch (event.type) {
    case "goal":
      return detail.includes("own") ? t("گل به خودی","Own goal") : detail.includes("penalty") ? t("گل از پنالتی","Penalty goal") : t("گل","Goal");
    case "card":
      return event.cardType === "red" ? t("کارت قرمز","Red card") : event.cardType === "yellow_red" ? t("کارت زرد دوم","Second yellow") : t("کارت زرد","Yellow card");
    case "substitution": return t("تعویض","Substitution");
    case "var": return t("بازبینی ویدئویی","VAR review");
    case "injury_time": return t("وقت اضافه","Added time");
    case "period":
      if (/\bft\b|full time|ended/.test(detail)) return t("پایان مسابقه", "Full time");
      if (/\bht\b|half.?time/.test(detail)) return t("پایان نیمه اول", "Half time");
      if (/2nd|second half/.test(detail)) return t("شروع نیمه دوم", "Second half");
      if (/1st|kick.?off|start/.test(detail)) return t("آغاز مسابقه", "Kick-off");
      return t("دوره مسابقه","Match period");
    default: return t("رویداد بازی","Match incident");
  }
}

function eventStyle(event: LiveIncident) {
  if (event.type === "goal") return { icon: CircleDot, tint: "border-emerald-300/20 bg-emerald-300/10 text-emerald-200" };
  if (event.type === "card") return { icon: Square, tint: event.cardType === "red" ? "border-rose-300/20 bg-rose-300/10 text-rose-200" : "border-amber-300/20 bg-amber-300/10 text-amber-200" };
  if (event.type === "substitution") return { icon: ArrowUpDown, tint: "border-sky-300/20 bg-sky-300/10 text-sky-200" };
  if (event.type === "var") return { icon: Tv, tint: "border-violet-300/20 bg-violet-300/10 text-violet-200" };
  return { icon: Flag, tint: "border-white/10 bg-white/5 text-white/75" };
}

export function Incidents({events, ctx}: {events: LiveIncident[]; ctx: Context}) {
  const [filter, setFilter] = useState<"all" | "goal" | "card" | "substitution">("all");
  const {t, language} = ctx;
  if (!events.length) return <Empty icon={Clock3} title={t("هنوز رویدادی ثبت نشده است","No events recorded yet")} />;
  const filters = [
    {id: "all", label: t("همه","All")},
    {id: "goal", label: t("گل‌ها","Goals")},
    {id: "card", label: t("کارت‌ها","Cards")},
    {id: "substitution", label: t("تعویض‌ها","Subs")},
  ] as const;
  const shown = events.filter(event => filter === "all" || event.type === filter)
    .sort((a,b) => Number(Boolean(b.isPenaltyShootout)) - Number(Boolean(a.isPenaltyShootout)) ||
      b.time - a.time || (b.addedTime ?? 0) - (a.addedTime ?? 0));

  return <div className="space-y-4">
    <Title icon={Clock3}>{t("رویدادهای مسابقه", "Match incidents")}</Title>
    <div className="flex flex-wrap gap-1.5">
      {filters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}
        className={"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-semibold " +
          (filter === item.id ? "border-emerald-300/35 bg-emerald-300/15 text-emerald-200" : "border-white/10 bg-white/[.04] text-white/65 hover:text-white")}>
        {item.label}<span className="text-white/60">{num(item.id === "all" ? events.length : events.filter(event => event.type === item.id).length,language)}</span>
      </button>)}
    </div>
    {!shown.length ? <Empty icon={Flag} title={t("رویدادی در این دسته نیست","No events in this category")} /> :
      <ol className="space-y-2">
        {shown.map((event,i) => {
          const team = event.isHome === true ? ctx.home : event.isHome === false ? ctx.away : null;
          const {icon: Icon, tint} = eventStyle(event);
          const title = incidentTitle(event,t);
          const minute = event.isPenaltyShootout ? t("پنالتی","PEN") : Number.isFinite(event.time)
            ? num(event.time,language) + (event.addedTime ? "+" + num(event.addedTime,language) : "") + "′" : "–";
          return <li key={event.id ?? i} className={panel + " grid grid-cols-[2.4rem_1fr] items-stretch sm:grid-cols-[3.15rem_1fr]"}>
            <div className={"grid place-content-center gap-1 justify-items-center border-e py-2 " + tint}>
              <Icon size={16} aria-hidden="true" /><bdi dir="ltr" className="text-[10px] font-bold tabular-nums">{minute}</bdi>
            </div>
            <div className="min-w-0 px-3 py-2.5 sm:px-4">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h4 className="text-xs font-bold">{title}</h4>
                {team && <span className="min-w-0 break-words text-[11px] text-white/55">{name(team,language)}</span>}
                {event.score?.home != null && event.score.away != null && <bdi dir="ltr" className="ms-auto rounded-md bg-white/10 px-1.5 py-0.5 text-xs font-bold tabular-nums">{num(event.score.home,language)} – {num(event.score.away,language)}</bdi>}
              </div>
              {event.type === "substitution" ? <div className="mt-1 grid gap-1">
                {event.playerInName && <p className="flex items-center gap-1.5 break-words text-xs text-emerald-200"><ArrowUp size={12} className="shrink-0" /><span className="sr-only">{t("ورود", "On")}</span><bdi>{event.playerInName}</bdi></p>}
                {event.playerOutName && <p className="flex items-center gap-1.5 break-words text-xs text-rose-200"><ArrowDown size={12} className="shrink-0" /><span className="sr-only">{t("خروج", "Off")}</span><bdi>{event.playerOutName}</bdi></p>}
              </div> : event.playerName && <p className="mt-1 break-words text-sm font-semibold"><bdi>{event.playerName}</bdi></p>}
              {event.assistName && <p className="mt-1 break-words text-[11px] text-white/65">{t("پاس گل","Assist")} · <bdi>{event.assistName}</bdi></p>}
              {event.detail && event.type !== "goal" && event.type !== "period" && <p className="mt-1 break-words text-[11px] text-white/65"><bdi>{event.detail}</bdi></p>}
            </div>
          </li>;
        })}
      </ol>}
  </div>;
}

function incidentMinute(event: LiveIncident, language: Lang, t: Translate) {
  if (event.isPenaltyShootout) return t("پنالتی", "PEN");
  const minute = Number(event.time);
  if (!Number.isInteger(minute) || minute < 0 || minute > 120) return t("بدون دقیقه", "—");
  const added = Number(event.addedTime);
  // Some provider payloads use sentinel values such as 999 for stoppage time.
  // Never expose those provider artifacts to users.
  const suffix = Number.isInteger(added) && added > 0 && added <= 15 ? `+${num(added, language)}` : "";
  return `${num(minute, language)}${suffix}′`;
}

function SoccerBallIcon({size = 14}: {size?: number}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 8l3.8 2.8-1.45 4.45H9.65L8.2 10.8 12 8Zm0-3V2.6M5.5 9.5 2.05 13M18.5 9.5 21.95 13M8 17.5l-4.65-.5M16 17.5l4.65-.5M8 17.5l2.5 4.4M16 17.5l-2.5 4.4M12 5 8.6 2.6M12 5l3.4-2.4M5.5 9.5l-1-4.1M18.5 9.5l1-4.1" /></svg>;
}

/** A cinematic, side-aware match timeline with event cards sized to content. */
export function PremiumIncidents({events, ctx}: {events: LiveIncident[]; ctx: Context}) {
  const [filter, setFilter] = useState<"all" | "goal" | "card" | "substitution">("all");
  const {t, language} = ctx;
  if (!events.length) return <Empty icon={Clock3} title={t("هنوز رویدادی ثبت نشده است", "No events recorded yet")} />;
  const filters = [
    {id: "all", label: t("همه", "All")}, {id: "goal", label: t("گل‌ها", "Goals")},
    {id: "card", label: t("کارت‌ها", "Cards")}, {id: "substitution", label: t("تعویض‌ها", "Subs")},
  ] as const;
  const shown = events.filter(event => filter === "all" || event.type === filter).sort((a,b) => (a.time ?? 0) - (b.time ?? 0) || (a.addedTime ?? 0) - (b.addedTime ?? 0));
  const score = shown.reduce((last,event) => event.score ?? last, null as {home:number;away:number} | null);
  const eventColours = (event: LiveIncident) => event.type === "goal" ? "border-emerald-300/25 bg-emerald-300/10 text-emerald-200" : event.type === "card" ? (event.cardType === "red" ? "border-rose-300/25 bg-rose-300/10 text-rose-200" : "border-amber-300/25 bg-amber-300/10 text-amber-200") : event.type === "substitution" ? "border-sky-300/25 bg-sky-300/10 text-sky-200" : event.type === "var" ? "border-violet-300/25 bg-violet-300/10 text-violet-200" : "border-white/10 bg-white/[.04] text-white/70";
  return <section className="w-full overflow-hidden rounded-[1.5rem] border border-white/[.12] bg-[#0b151a] shadow-[0_24px_70px_rgba(0,0,0,.24)]">
    <header className="bg-[radial-gradient(circle_at_50%_-20%,#2b4d43,#111c22_65%)] px-4 pb-4 pt-5 sm:px-7"><div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-black uppercase tracking-[.22em] text-emerald-300">{t("ضربان مسابقه", "MATCH PULSE")}</p><h3 className="mt-1 text-xl font-black tracking-tight">{t("رویدادهای مسابقه", "Match incidents")}</h3><p className="mt-1 text-xs text-white/50">{t("هر لحظه، با زمینه و جزئیات خودش", "Every moment, with its own context")}</p></div>{score && <div dir="ltr" className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-center"><span className="block text-[9px] uppercase tracking-widest text-white/45">{t("نتیجه فعلی", "Score")}</span><b className="mt-0.5 block text-xl font-black tabular-nums">{score.home} – {score.away}</b></div>}</div><div className="mt-5 flex gap-1.5 overflow-x-auto pb-1">{filters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${filter === item.id ? "border-emerald-300/40 bg-emerald-300/15 text-emerald-100" : "border-white/10 bg-white/[.04] text-white/55 hover:text-white"}`}>{item.label}<span className="ms-1.5 opacity-60">{num(item.id === "all" ? events.length : events.filter(event => event.type === item.id).length,language)}</span></button>)}</div></header>
    {!shown.length ? <div className="p-8"><Empty icon={Flag} title={t("در این دسته رویدادی نیست", "No incidents in this category")} /></div> : <ol className="relative space-y-3 px-3 py-5 sm:px-7 sm:py-7">{shown.map((event,index) => { const team = event.isHome === true ? ctx.home : event.isHome === false ? ctx.away : null; const {icon: Icon} = eventStyle(event); const side = event.isHome === true ? "home" : event.isHome === false ? "away" : "neutral"; const tone = eventColours(event); return <li key={event.id ?? index} className={`relative flex items-stretch gap-2 sm:gap-4 ${side === "away" ? "sm:flex-row-reverse" : ""}`}><div className={`flex w-[3.4rem] shrink-0 flex-col items-center justify-center rounded-2xl border ${tone}`}><Icon size={17} aria-hidden="true" /><bdi dir="ltr" className="mt-1 text-[10px] font-black tabular-nums">{incidentMinute(event,language,t)}</bdi></div><article className={`min-w-0 flex-1 rounded-2xl border border-white/[.1] bg-[#122027] p-3 shadow-[0_8px_24px_rgba(0,0,0,.14)] sm:max-w-[46rem] ${side === "home" ? "sm:me-auto" : side === "away" ? "sm:ms-auto" : "sm:mx-auto"}`}><div className="flex items-start gap-3">{team && <TeamCrest name={name(team,language)} logo={team.logoUrl || team.logo} className="!size-9 shrink-0 rounded-xl bg-black/20 object-contain p-1" />}<div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h4 className="text-sm font-black">{incidentTitle(event,t)}</h4>{team && <span className="truncate text-[10px] font-semibold text-white/45">{name(team,language)}</span>}</div>{event.type === "substitution" ? <div className="mt-2 grid gap-1.5"><p className="flex items-center gap-2 text-xs font-semibold text-emerald-200"><ArrowUp size={13} />{event.playerInName ? <bdi>{event.playerInName}</bdi> : <span>{t("بازیکن وارد شد", "Player on")}</span>}</p><p className="flex items-center gap-2 text-xs font-semibold text-rose-200"><ArrowDown size={13} />{event.playerOutName ? <bdi>{event.playerOutName}</bdi> : <span>{t("بازیکن خارج شد", "Player off")}</span>}</p></div> : event.playerName && <p className="mt-2 text-base font-bold"><bdi>{event.playerName}</bdi></p>}{event.assistName && <p className="mt-2 text-[11px] text-white/55">{t("پاس گل", "Assist")} · <bdi>{event.assistName}</bdi></p>}</div>{event.score?.home != null && event.score.away != null && <bdi dir="ltr" className="shrink-0 rounded-xl bg-white/[.07] px-2 py-1 text-xs font-black tabular-nums">{num(event.score.home,language)}–{num(event.score.away,language)}</bdi>}</div></article></li>;})}</ol>}
  </section>;
}

/** Minimal center-line timeline inspired by elite live-score products. */
export function MinimalIncidents({events, ctx}: {events: LiveIncident[]; ctx: Context}) {
  const [filter, setFilter] = useState<"all" | "goal" | "card" | "substitution">("all");
  const {t, language} = ctx;
  if (!events.length) return <Empty icon={Clock3} title={t("هنوز رویدادی ثبت نشده است", "No events recorded yet")} />;
  const filters = [{id:"all",label:t("همه","All")},{id:"goal",label:t("گل","Goals")},{id:"card",label:t("کارت","Cards")},{id:"substitution",label:t("تعویض","Subs")}] as const;
  const shown = events.filter(event => filter === "all" || event.type === filter).sort((a,b) => (a.time ?? 0) - (b.time ?? 0) || (a.addedTime ?? 0) - (b.addedTime ?? 0));
  const tone = (event: LiveIncident) => event.type === "goal" ? "text-emerald-300" : event.type === "card" ? (event.cardType === "red" ? "text-rose-300" : "text-amber-300") : event.type === "substitution" ? "text-sky-300" : event.type === "var" ? "text-violet-300" : "text-white/60";
  const card = (event: LiveIncident) => event.type === "goal" ? "bg-emerald-300" : event.type === "card" ? (event.cardType === "red" ? "bg-rose-400" : "bg-amber-300") : event.type === "substitution" ? "bg-sky-300" : "bg-white/35";
  return <section className="w-full overflow-hidden rounded-[1.25rem] border border-white/[.1] bg-[#0d171c]">
    <header className="border-b border-white/[.1] px-4 pb-3 pt-4 sm:px-6"><div className="flex items-center justify-between"><div><p className="text-[10px] font-black uppercase tracking-[.2em] text-emerald-300">{t("گزارش زنده", "LIVE FEED")}</p><h3 className="mt-1 text-base font-black">{t("رویدادهای مسابقه", "Match incidents")}</h3></div><Clock3 size={18} className="text-white/45" /></div><div className="mt-3 flex gap-1 overflow-x-auto">{filters.map(item => <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full px-3 py-1 text-[10px] font-bold ${filter === item.id ? "bg-emerald-300 text-[#071b13]" : "bg-white/[.06] text-white/55"}`}>{item.label} <span className="opacity-60">{num(item.id === "all" ? events.length : events.filter(event => event.type === item.id).length,language)}</span></button>)}</div></header>
    <div className="relative px-3 py-4 sm:px-10 sm:py-6"><div className="pointer-events-none absolute bottom-4 start-1/2 top-4 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-white/15 to-transparent" />
      <ol className="relative space-y-2">{shown.map((event,index) => { const {icon: Icon} = eventStyle(event); const home = event.isHome !== false; const team = event.isHome === true ? ctx.home : event.isHome === false ? ctx.away : null; const title = incidentTitle(event,t); const minute = incidentMinute(event,language,t); const content = event.type === "substitution" ? <div className="space-y-0.5"><p className="text-xs font-semibold text-emerald-300"><ArrowUp size={12} className="me-1 inline" />{event.playerInName || t("ورود بازیکن", "Player on")}</p><p className="text-xs font-semibold text-rose-300"><ArrowDown size={12} className="me-1 inline" />{event.playerOutName || t("خروج بازیکن", "Player off")}</p></div> : <><p className="text-xs font-bold sm:text-sm"><bdi>{event.playerName || title}</bdi></p>{event.playerName && <p className="mt-0.5 text-[10px] text-white/45">{title}{team ? ` · ${name(team,language)}` : ""}</p>}</>;
          return <li key={event.id ?? index} className="grid min-h-12 grid-cols-[minmax(0,1fr)_2.25rem_2.25rem_minmax(0,1fr)] items-center gap-1.5 sm:gap-3"><div className={home ? "col-start-1 row-start-1 text-end" : "col-start-4 row-start-1 text-start"}>{content}{event.assistName && <p className="mt-1 text-[10px] text-white/45">{t("پاس گل", "Assist")} · {event.assistName}</p>}</div><div className={(home ? "col-start-2" : "col-start-3") + " row-start-1 z-[1] flex justify-center"}><span className={`grid size-8 place-items-center rounded-full border-4 border-[#0d171c] ${card(event)} ${tone(event)}`}><Icon size={14} className="text-[#071217]" /></span></div><div className={(home ? "col-start-1 justify-self-start" : "col-start-4 justify-self-end") + " row-start-1 z-[1] rounded-full border border-white/[.08] bg-[#172329] px-2 py-1 text-[10px] font-black tabular-nums text-white/75"}>{minute}</div></li>;})}</ol>
    </div>
  </section>;
}

/** Single-column, collision-safe timeline matching the compact reference layout. */
export function MinimalIncidentsV2({events, ctx}: {events: LiveIncident[]; ctx: Context}) {
  const [filter, setFilter] = useState<"all" | "goal" | "card" | "substitution">("all");
  const {t, language} = ctx;
  if (!events.length) return <Empty icon={Clock3} title={t("هنوز رویدادی ثبت نشده است", "No events recorded yet")} />;
  const filters = [{id:"all",label:t("همه","All")},{id:"goal",label:t("گل","Goals")},{id:"card",label:t("کارت","Cards")},{id:"substitution",label:t("تعویض","Subs")}] as const;
  const shown = events.filter(event => filter === "all" || event.type === filter).sort((a,b) => (a.time ?? 0) - (b.time ?? 0) || (a.addedTime ?? 0) - (b.addedTime ?? 0));
  const iconTone = (event: LiveIncident) => event.type === "goal" ? "bg-emerald-300 text-[#071b13]" : event.type === "card" ? (event.cardType === "red" ? "bg-rose-400 text-white" : "bg-amber-300 text-[#261b00]") : event.type === "substitution" ? "bg-sky-300 text-[#071b13]" : "bg-white/20 text-white/80";
  return <section className="w-full overflow-hidden rounded-[1.25rem] border border-white/[.1] bg-[#0d171c]"><header className="border-b border-white/[.1] px-4 pb-3 pt-4 sm:px-7"><div className="flex items-center justify-between"><div><p className="text-[10px] font-black uppercase tracking-[.2em] text-emerald-300">{t("گزارش زنده", "LIVE FEED")}</p><h3 className="mt-1 text-base font-black">{t("رویدادهای مسابقه", "Match incidents")}</h3></div><Clock3 size={18} className="text-white/45" /></div><div className="mt-3 flex gap-1 overflow-x-auto">{filters.map(item => <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full px-3 py-1 text-[10px] font-bold ${filter === item.id ? "bg-emerald-300 text-[#071b13]" : "bg-white/[.06] text-white/55"}`}>{item.label} <span className="opacity-60">{num(item.id === "all" ? events.length : events.filter(event => event.type === item.id).length,language)}</span></button>)}</div></header><div className="relative px-3 py-5 sm:px-8 sm:py-7"><div className="pointer-events-none absolute bottom-5 start-1/2 top-5 w-px -translate-x-1/2 bg-white/10" /><ol className="relative space-y-3">{shown.map((event,index) => { const {icon: Icon} = eventStyle(event); const home = event.isHome === true; const away = event.isHome === false; const team = home ? ctx.home : away ? ctx.away : null; const title = incidentTitle(event,t); if (event.type === "period" || event.type === "injury_time") return <li key={event.id ?? index} className="grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)] items-center gap-2 py-2"><span className="h-px bg-white/10" /><span className="z-[1] rounded-full bg-[#0d171c] px-1 text-center text-[10px] font-black text-white/65">{event.type === "injury_time" ? `+${num(event.addedTime ?? event.time,language)}` : title}</span><span className="h-px bg-white/10" /></li>; const content = event.type === "substitution" ? <div><p className="text-xs font-semibold text-emerald-300"><ArrowUp size={12} className="me-1 inline" />{event.playerInName || t("ورود بازیکن", "Player on")}</p><p className="mt-0.5 text-xs font-semibold text-rose-300"><ArrowDown size={12} className="me-1 inline" />{event.playerOutName || t("خروج بازیکن", "Player off")}</p></div> : <div><p className="text-xs font-bold sm:text-sm">{event.playerName || title}</p>{event.playerName && <p className="mt-0.5 text-[10px] text-white/45">{title}{team ? ` · ${name(team,language)}` : ""}</p>}</div>; return <li key={event.id ?? index} className="grid min-h-12 grid-cols-[minmax(0,1fr)_2.5rem_2.5rem_minmax(0,1fr)] items-center gap-2 sm:gap-3"><div className={home ? "col-start-1 row-start-1 pe-2 text-end" : away ? "col-start-4 row-start-1 ps-2 text-start" : "col-span-2 col-start-2 row-start-1 text-center"}>{content}{event.assistName && <p className="mt-1 text-[10px] text-white/45">{t("پاس گل", "Assist")} · {event.assistName}</p>}</div><div className={(home ? "col-start-2" : away ? "col-start-3" : "col-start-2") + " row-start-1 z-[1] flex justify-center"}><span className={`grid size-8 place-items-center rounded-full border-4 border-[#0d171c] ${iconTone(event)}`}><Icon size={14} /></span></div><div className={(home ? "col-start-1 justify-self-start" : away ? "col-start-4 justify-self-end" : "col-start-3") + " row-start-1 z-[1] rounded-full border border-white/[.08] bg-[#172329] px-2 py-1 text-[10px] font-black tabular-nums text-white/75"}>{incidentMinute(event,language,t)}</div></li>;})}</ol></div></section>;
}

/** Pixel-oriented incident layout: two open sides, outer minute pills, no divider. */
export function ReferenceIncidents({events, ctx}: {events: LiveIncident[]; ctx: Context}) {
  const [filter, setFilter] = useState<"all" | "goal" | "card" | "substitution">("all");
  const {t, language} = ctx;
  if (!events.length) return <Empty icon={Clock3} title={t("هنوز رویدادی ثبت نشده است", "No events recorded yet")} />;
  const filters = [{id:"all",label:t("همه","All")},{id:"goal",label:t("گل‌ها","Goals")},{id:"card",label:t("کارت‌ها","Cards")},{id:"substitution",label:t("تعویض‌ها","Subs")}] as const;
  const shown = events.filter(event => filter === "all" || event.type === filter).sort((a,b) => (a.time ?? 0) - (b.time ?? 0) || (a.addedTime ?? 0) - (b.addedTime ?? 0));
  const cardColour = (event: LiveIncident) => event.cardType === "red" ? "bg-rose-400" : "bg-amber-300";
  const renderEvent = (event: LiveIncident, home: boolean, index: number) => {
    const {icon: Icon} = eventStyle(event);
    const team = event.isHome === true ? ctx.home : event.isHome === false ? ctx.away : null;
    const title = incidentTitle(event,t);
    const minute = incidentMinute(event,language,t);
    const body = event.type === "substitution" ? <div className="leading-tight"><p className="text-[clamp(.72rem,2.4vw,1.05rem)] font-bold text-emerald-300"><ArrowUp size={15} className="me-1 inline" />{event.playerInName || t("ورود بازیکن", "Player on")}</p><p className="mt-1 text-[clamp(.72rem,2.4vw,1.05rem)] font-bold text-rose-300"><ArrowDown size={15} className="me-1 inline" />{event.playerOutName || t("خروج بازیکن", "Player off")}</p></div> : <div><p className="text-[clamp(.78rem,2.7vw,1.28rem)] font-black leading-tight"><bdi>{event.playerName || title}</bdi></p>{event.playerName && <p className="mt-1 text-[clamp(.62rem,2vw,.95rem)] text-white/55">{title}{team ? ` · ${name(team,language)}` : ""}</p>}</div>;
    const eventIcon = event.type === "goal" ? <SoccerBallIcon size={24} /> : event.type === "card" ? <span className={`block size-6 rounded-[5px] ${cardColour(event)}`} /> : <Icon size={24} />;
    const score = event.score?.home != null && event.score.away != null ? <bdi dir="ltr" className="rounded-md bg-emerald-300 px-2 py-0.5 text-[clamp(.7rem,2.5vw,1rem)] font-black text-[#062016]">{num(event.score.home,language)}–{num(event.score.away,language)}</bdi> : null;
    return <li key={event.id ?? index} className={`grid min-h-[4.5rem] grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 py-2 sm:min-h-[5.5rem] sm:gap-4 ${event.type === "goal" ? "col-span-4 rounded-xl bg-[linear-gradient(90deg,transparent,#07382c_18%,#07382c_82%,transparent)] px-2" : ""}`}>
      {home ? <><div className="justify-self-start rounded-[10px] border-2 border-white/55 px-2.5 py-1 text-[clamp(.75rem,2.8vw,1.1rem)] font-black tabular-nums text-white/90 sm:px-3">{minute}</div><div className="flex justify-center text-white/90">{eventIcon}</div><div className="min-w-0 text-start">{body}{score && <span className="ms-2 inline-flex align-middle">{score}</span>}{event.assistName && <p className="mt-1 text-[11px] text-white/50">{t("پاس گل", "Assist")} · {event.assistName}</p>}</div><div /></> : <><div /><div className="min-w-0 text-end">{body}{score && <span className="ms-2 inline-flex align-middle">{score}</span>}{event.assistName && <p className="mt-1 text-[11px] text-white/50">{t("پاس گل", "Assist")} · {event.assistName}</p>}</div><div className="flex justify-center text-white/90">{eventIcon}</div><div className="justify-self-end rounded-[10px] border-2 border-white/55 px-2.5 py-1 text-[clamp(.75rem,2.8vw,1.1rem)] font-black tabular-nums text-white/90 sm:px-3">{minute}</div></>}
    </li>;
  };
  return <section className="w-full overflow-hidden bg-[#0b141b] text-white"><header className="border-b border-white/[.12] px-4 pb-3 pt-4 sm:px-10"><div className="flex items-center justify-between"><div><p className="text-[10px] font-black uppercase tracking-[.2em] text-emerald-300">{t("رویدادها", "INCIDENTS")}</p><h3 className="mt-1 text-lg font-black">{t("گزارش مسابقه", "Match report")}</h3></div><Clock3 size={19} className="text-white/45" /></div><div className="mt-3 flex gap-1 overflow-x-auto">{filters.map(item => <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full px-3 py-1 text-[10px] font-bold ${filter === item.id ? "bg-emerald-300 text-[#071b13]" : "bg-white/[.06] text-white/55"}`}>{item.label} <span className="opacity-60">{num(item.id === "all" ? events.length : events.filter(event => event.type === item.id).length,language)}</span></button>)}</div></header><ol className="grid grid-cols-4 gap-x-1 px-3 py-5 sm:gap-x-5 sm:px-10 sm:py-8">{shown.map((event,index) => { if (event.type === "period" || event.type === "injury_time") return <li key={event.id ?? index} className="col-span-4 flex items-center gap-4 py-4"><span className="h-px flex-1 bg-white/40" /><span className="shrink-0 text-[clamp(.8rem,2.7vw,1.2rem)] font-black tracking-wide text-white/85">{event.type === "injury_time" ? `+${num(event.addedTime ?? event.time,language)} ${t("دقیقه اضافه", "minutes added")}` : incidentTitle(event,t)}</span><span className="h-px flex-1 bg-white/40" /></li>; return renderEvent(event, event.isHome !== false, index);})}</ol></section>;
}

/** Full-width editorial incident feed: no record cards, only alignment and rhythm. */
export function EditorialIncidents({events, ctx}: {events: LiveIncident[]; ctx: Context}) {
  const [filter, setFilter] = useState<"all" | "goal" | "card" | "substitution">("all");
  const {t, language} = ctx;
  if (!events.length) return <Empty icon={Clock3} title={t("هنوز رویدادی ثبت نشده است", "No events recorded yet")} />;
  const filters = [{id:"all",label:t("همه","All")},{id:"goal",label:t("گل‌ها","Goals")},{id:"card",label:t("کارت‌ها","Cards")},{id:"substitution",label:t("تعویض‌ها","Subs")}] as const;
  const shown = events.filter(event => filter === "all" || event.type === filter).sort((a,b) => (a.time ?? 0) - (b.time ?? 0) || (a.addedTime ?? 0) - (b.addedTime ?? 0));
  const playerId = (event: LiveIncident) => Number((event.raw as any)?.player?.id ?? (event.raw as any)?.playerId ?? (event.raw as any)?.playerIn?.id ?? (event.raw as any)?.playerOut?.id) || null;
  const icon = (event: LiveIncident) => event.type === "goal" ? <SoccerBallIcon size={22} /> : event.type === "card" ? <span className={`block size-5 rounded-[4px] ${event.cardType === "red" ? "bg-rose-400" : "bg-amber-300"}`} /> : event.type === "substitution" ? <ArrowUpDown size={21} /> : event.type === "var" ? <Tv size={21} /> : <Flag size={20} />;
  const tone = (event: LiveIncident) => event.type === "goal" ? "text-emerald-300" : event.type === "card" ? (event.cardType === "red" ? "text-rose-300" : "text-amber-300") : event.type === "substitution" ? "text-sky-300" : "text-white/60";
  return <section className="w-full overflow-hidden bg-[#0b141b] text-white"><header className="border-b border-white/[.1] px-4 pb-4 pt-5 sm:px-8"><div className="flex items-center justify-between"><div><p className="text-[10px] font-black uppercase tracking-[.22em] text-emerald-300">{t("ضربان مسابقه", "MATCH PULSE")}</p><h3 className="mt-1 text-xl font-black">{t("رویدادهای مسابقه", "Match incidents")}</h3></div><Clock3 size={20} className="text-white/45" /></div><div className="mt-4 flex gap-1.5 overflow-x-auto">{filters.map(item => <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full px-3 py-1.5 text-[10px] font-bold ${filter === item.id ? "bg-emerald-300 text-[#061c14]" : "bg-white/[.06] text-white/55"}`}>{item.label} <span className="ms-1 opacity-60">{num(item.id === "all" ? events.length : events.filter(event => event.type === item.id).length,language)}</span></button>)}</div></header><ol className="w-full">{shown.map((event,index) => { const home = event.isHome !== false; const team = event.isHome === true ? ctx.home : event.isHome === false ? ctx.away : null; const id = playerId(event); const title = incidentTitle(event,t); const score = event.score?.home != null && event.score.away != null ? <bdi dir="ltr" className="ms-2 rounded-md bg-emerald-300 px-2 py-0.5 text-[11px] font-black text-[#062016]">{num(event.score.home,language)}–{num(event.score.away,language)}</bdi> : null; if (event.type === "period" || event.type === "injury_time") return <li key={event.id ?? index} className="flex w-full items-center gap-4 border-b border-white/[.08] px-4 py-6 sm:px-12"><span className="h-px flex-1 bg-white/25" /><strong className="shrink-0 text-xs font-black tracking-[.12em] text-white/75 sm:text-sm">{event.type === "injury_time" ? `+${num(event.addedTime ?? event.time,language)} ${t("دقیقه اضافه", "minutes added")}` : title}</strong><span className="h-px flex-1 bg-white/25" /></li>; const body = event.type === "substitution" ? <div><p className="text-sm font-bold text-emerald-300">{event.playerInName || t("ورود بازیکن", "Player on")}</p><p className="mt-1 text-sm font-bold text-rose-300">{event.playerOutName || t("خروج بازیکن", "Player off")}</p></div> : <div><p className="text-[clamp(.95rem,3vw,1.35rem)] font-black leading-tight"><bdi>{event.playerName || title}</bdi>{score}</p>{event.playerName && <p className="mt-1 text-xs text-white/50">{title}{team ? ` · ${name(team,language)}` : ""}</p>}</div>; return <li key={event.id ?? index} className={`flex w-full items-center gap-3 border-b border-white/[.08] px-4 py-4 sm:gap-5 sm:px-12 sm:py-6 ${event.type === "goal" ? "bg-[linear-gradient(90deg,transparent,#06392d_32%,#06392d_68%,transparent)]" : ""} ${home ? "flex-row" : "flex-row-reverse"}`}><div className="flex shrink-0 items-center gap-2">{team && <TeamCrest name={name(team,language)} logo={team.logoUrl || team.logo} className="!size-9 rounded-full bg-white/[.06] object-contain p-1 sm:!size-11" />}{id && event.playerName && <img src={`/api/player-image/${id}`} alt="" className="size-9 rounded-full object-cover ring-2 ring-white/10 sm:size-11" />}</div><div className={`flex min-w-0 flex-1 items-center gap-3 ${home ? "text-start" : "flex-row-reverse text-end"}`}><div className={`${tone(event)} shrink-0`}>{icon(event)}</div><div className="min-w-0 flex-1">{body}{event.assistName && <p className="mt-1 text-xs text-white/45">{t("پاس گل", "Assist")} · {event.assistName}</p>}</div></div><span className="shrink-0 rounded-[10px] border-2 border-white/55 px-2.5 py-1 text-sm font-black tabular-nums text-white/90 sm:px-3 sm:text-base">{incidentMinute(event,language,t)}</span></li>;})}</ol></section>;
}

export function CompactEditorialIncidents({events, ctx}: {events: LiveIncident[]; ctx: Context}) {
  const [filter, setFilter] = useState<"all" | "goal" | "card" | "substitution">("all");
  const {t, language} = ctx;
  const filters = [{id:"all",label:t("همه","All")},{id:"goal",label:t("گل‌ها","Goals")},{id:"card",label:t("کارت‌ها","Cards")},{id:"substitution",label:t("تعویض‌ها","Subs")}] as const;
  const list = events.filter(event => filter === "all" || event.type === filter).sort((a,b) => (a.time ?? 0) - (b.time ?? 0));
  const playerId = (event: LiveIncident) => Number((event.raw as any)?.player?.id ?? (event.raw as any)?.playerId) || null;
  const icon = (event: LiveIncident) => event.type === "goal" ? <SoccerBallIcon size={18} /> : event.type === "card" ? <span className={`block size-4 rounded-[3px] ${event.cardType === "red" ? "bg-rose-400" : "bg-amber-300"}`} /> : event.type === "substitution" ? <ArrowUpDown size={18} /> : <Flag size={17} />;
  const renderSide = (event: LiveIncident, home: boolean, index: number) => {
    const team = event.isHome === true ? ctx.home : event.isHome === false ? ctx.away : null;
    const portraitName = event.playerName || event.playerInName || event.playerOutName || "Player";
    const body = event.type === "substitution" ? <div><p className="text-xs font-semibold text-emerald-300">{event.playerInName || t("ورود بازیکن","Player on")}</p><p className="mt-0.5 text-xs font-semibold text-rose-300">{event.playerOutName || t("خروج بازیکن","Player off")}</p></div> : <div><p className="text-sm font-semibold leading-tight">{event.playerName || incidentTitle(event,t)}</p>{event.playerName && <p className="mt-0.5 text-[10px] text-white/45">{incidentTitle(event,t)}{team ? ` · ${name(team,language)}` : ""}</p>}</div>;
    return <li key={event.id ?? index} className={`flex w-full items-center gap-2 border-b border-white/[.07] px-3 py-2.5 sm:gap-4 sm:px-8 sm:py-3 ${home ? "flex-row" : "flex-row-reverse"} ${event.type === "goal" ? "bg-emerald-400/[.06]" : ""}`}><div className="flex shrink-0 items-center gap-1.5">{team && <TeamCrest name={name(team,language)} logo={team.logoUrl || team.logo} className="!size-7 rounded-full object-contain p-0.5 sm:!size-8" />}<PlayerPortrait id={playerId(event)} name={portraitName} className="!size-7 sm:!size-8" /></div><div className={`flex min-w-0 flex-1 items-center gap-2 ${home ? "text-start" : "flex-row-reverse text-end"}`}><span className={`shrink-0 ${event.type === "goal" ? "text-emerald-300" : event.type === "card" ? (event.cardType === "red" ? "text-rose-300" : "text-amber-300") : "text-white/60"}`}>{icon(event)}</span><div className="min-w-0 flex-1">{body}{event.score && <bdi dir="ltr" className="ms-1.5 rounded bg-emerald-300 px-1.5 py-0.5 text-[10px] font-semibold text-[#062016]">{num(event.score.home,language)}–{num(event.score.away,language)}</bdi>}</div></div><span className="shrink-0 rounded-md border border-white/40 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white/75">{incidentMinute(event,language,t)}</span></li>;
  };
  const renderListItem = (event: LiveIncident, index: number) => {
    // Match-wide milestones must never be assigned to either side.
    if (event.type === "period" || event.type === "injury_time" || (event.isHome !== true && event.isHome !== false)) {
      const added = event.type === "injury_time";
      const label = added ? t("وقت اضافه", "Added time") : incidentTitle(event,t);
      const marker = added
        ? `+${num(event.addedTime ?? event.time, language)}`
        : (event.type === "period" && Number.isFinite(event.time) ? incidentMinute(event, language, t) : "");
      return <li key={event.id ?? index} className="flex w-full justify-center px-3 py-2.5 sm:py-3" aria-label={`${label}${marker ? ` ${marker}` : ""}`}><div className="flex max-w-full items-center gap-2 rounded-full border border-white/[.14] bg-white/[.045] px-3 py-1.5 text-[10px] font-semibold text-white/70 shadow-[0_8px_24px_rgba(0,0,0,.12)]"><span aria-hidden="true" className="h-px w-5 bg-white/20 sm:w-8" /><Flag size={13} className="shrink-0 text-emerald-300/80" /><span className="truncate">{label}</span>{marker && <bdi dir="ltr" className="shrink-0 rounded-full bg-white/[.08] px-1.5 py-0.5 text-[9px] font-black tabular-nums text-white/80">{marker}</bdi>}<span aria-hidden="true" className="h-px w-5 bg-white/20 sm:w-8" /></div></li>;
    }
    return renderSide(event, event.isHome === true, index);
  };
  return <section className="w-full overflow-hidden bg-[#0b141b] text-white"><header className="border-b border-white/[.1] px-4 pb-3 pt-4 sm:px-8"><div className="flex items-center justify-between"><div><p className="text-[9px] font-semibold uppercase tracking-[.2em] text-emerald-300">{t("ضربان مسابقه","MATCH PULSE")}</p><h3 className="mt-0.5 text-base font-semibold">{t("رویدادهای مسابقه","Match incidents")}</h3></div><Clock3 size={17} className="text-white/40" /></div><div className="mt-2 flex gap-1 overflow-x-auto">{filters.map(item => <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] font-semibold ${filter === item.id ? "bg-emerald-300 text-[#061c14]" : "bg-white/[.06] text-white/55"}`}>{item.label} {num(item.id === "all" ? events.length : events.filter(event => event.type === item.id).length,language)}</button>)}</div></header><ol className="w-full">{list.map(renderListItem)}</ol></section>;
}

type History = NonNullable<NonNullable<MatchIntel["historical"]>["providerHistory"]>;

function FormResult({result, t}: {result?: string; t: Translate}) {
  const labels = result === "W" ? [t("ب","W"),t("برد","Win"),"border-emerald-300/20 bg-emerald-300/15 text-emerald-200"]
    : result === "D" ? [t("م","D"),t("مساوی","Draw"),"border-slate-400/20 bg-slate-400/15 text-slate-200"]
    : result === "L" ? [t("خ","L"),t("باخت","Loss"),"border-rose-300/20 bg-rose-300/15 text-rose-200"]
    : ["–","", "border-white/10 bg-white/5 text-white/60"];
  return <span title={labels[1]} aria-label={labels[1] || undefined} className={"grid size-7 shrink-0 place-items-center rounded-lg border text-[11px] font-black " + labels[2]}>{labels[0]}</span>;
}

export function FixturesForm({form, ctx}: {form?: History["form"]; ctx: Context}) {
  const {t, language} = ctx;
  if (!form?.home?.fixtures?.length && !form?.away?.fixtures?.length && !form?.home?.results?.length && !form?.away?.results?.length) {
    return <Empty icon={Activity} title={t("فرم تیم‌ها در دسترس نیست","Recent form unavailable")} />;
  }
  return <div className="space-y-3">
    <Title icon={Activity}>{t("فرم اخیر تیم‌ها","Recent form")}</Title>
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {(["home","away"] as const).map(side => {
        const fixtures = form?.[side]?.fixtures ?? [];
        const results = fixtures.length ? fixtures.map(fixture => fixture.result) : form?.[side]?.results ?? [];
        return <section key={side} className={panel}>
          <div className="bg-[linear-gradient(110deg,#1d332c,transparent)] p-3 sm:p-4">
            <h4 className="text-sm font-bold"><TeamName team={ctx[side]} language={language} /></h4>
            {results.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{results.map((result,i) => <FormResult key={i} t={t} result={result} />)}</div>}
          </div>
          {fixtures.length > 0 && <ul className="divide-y divide-white/[.07] border-t border-white/[.07]">
            {fixtures.map((fixture,i) => <li key={fixture.fixtureId ?? i} className="flex min-w-0 items-center gap-2 px-3 py-2.5 sm:px-4">
              <div className="min-w-0 flex-1">
                <bdi className="text-xs font-bold">{fixture.opponent}</bdi>
                <p className="text-[10px] text-white/55">{fixture.leagueCode && <>{language === "fa" ? getLeague(fixture.leagueCode)?.faName : getLeague(fixture.leagueCode)?.enName} · </>}{date(fixture.date,language)} · {fixture.venue === "home" ? t("میزبان","Home") : t("مهمان","Away")}</p>
              </div>
              <bdi dir="ltr" className="text-xs font-bold tabular-nums">{num(fixture.goalsFor,language)} – {num(fixture.goalsAgainst,language)}</bdi>
              <FormResult t={t} result={fixture.result} />
            </li>)}
          </ul>}
          {!results.length && <p className="px-3 pb-4 text-xs text-white/60">{t("سابقه این تیم در دسترس نیست","No form data for this team")}</p>}
        </section>;
      })}
    </div>
  </div>;
}

/** Premium rivalry-style form view used by the match intelligence Form tab. */
export function RivalryForm({form, ctx}: {form?: History["form"]; ctx: Context}) {
  const {t, language} = ctx;
  const sideData = (["home", "away"] as const).map(side => {
    const fixtures = form?.[side]?.fixtures ?? [];
    const results = (fixtures.length ? fixtures.map(fixture => fixture.result) : form?.[side]?.results ?? []).slice(-5);
    const wins = results.filter(result => result === "W").length;
    const draws = results.filter(result => result === "D").length;
    return {side, fixtures: [...fixtures].reverse(), results: [...results].reverse(), wins, draws, points: wins * 3 + draws};
  });
  if (!sideData.some(item => item.results.length || item.fixtures.length)) return <Empty icon={Activity} title={t("فرم تیم‌ها در دسترس نیست", "Recent form unavailable")} />;
  const total = Math.max(1, sideData[0].points + sideData[1].points);
  const resultTone = (result?: string) => result === "W" ? "bg-emerald-400 text-[#071b13]" : result === "D" ? "bg-amber-300 text-[#261b00]" : result === "L" ? "bg-rose-400 text-white" : "bg-white/10 text-white/60";
  return <section className="w-full overflow-hidden rounded-[1.5rem] border border-white/[.12] bg-[#0d171c] shadow-[0_20px_60px_rgba(0,0,0,.2)]">
    <header className="border-b border-white/[.1] bg-[radial-gradient(circle_at_50%_-20%,#284b40,#111d23_62%)] px-4 pb-4 pt-5 sm:px-7">
      <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.22em] text-emerald-300">{t("فرم و رقابت", "FORM & RIVALRY")}</p><h3 className="mt-1 text-lg font-black tracking-tight sm:text-xl">{t("نبض رقابت", "Rivalry pulse")}</h3></div><Activity className="text-emerald-300" size={22} /></div>
      <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3" dir="ltr">
        {sideData.map((item, index) => <div key={item.side} className={"min-w-0 " + (index ? "text-right" : "text-left")}><div className={"flex items-center gap-2 " + (index ? "justify-end" : "justify-start")}><Crest team={ctx[item.side]} language={language} /><div className="min-w-0"><p className="truncate text-sm font-black sm:text-base">{name(ctx[item.side],language)}</p><p className="mt-0.5 text-[10px] text-white/50">{item.points} {t("امتیاز فرم", "form points")}</p></div></div></div>)}
        <div className="flex size-11 items-center justify-center rounded-full border border-white/15 bg-black/20 text-xs font-black text-white/60">VS</div>
      </div>
      <div className="mt-5 h-2 overflow-hidden rounded-full bg-white/10" dir="ltr"><div className="h-full rounded-full bg-gradient-to-r from-emerald-300 via-emerald-400 to-sky-300" style={{width: `${(sideData[0].points / total) * 100}%`}} /></div>
      <div className="mt-2 flex justify-between text-[10px] font-semibold text-white/45"><span>{t("فرم میزبان", "Home form")}</span><span>{t("فرم مهمان", "Away form")}</span></div>
    </header>
    <div className="grid divide-y divide-white/[.08] lg:grid-cols-2 lg:divide-x lg:divide-y-0" dir={language === "fa" ? "rtl" : "ltr"}>
      {sideData.map(item => <section key={item.side} className="min-w-0 p-4 sm:p-5"><div className="flex items-center justify-between gap-3"><h4 className="flex min-w-0 items-center gap-2 text-sm font-black"><Crest team={ctx[item.side]} language={language} /><span className="truncate">{name(ctx[item.side],language)}</span></h4><div className="flex gap-1" aria-label={t("پنج نتیجه اخیر", "Last five results")}>{[0,1,2,3,4].map(index => <span key={index} className={`grid size-6 place-items-center rounded-full text-[9px] font-black ${resultTone(item.results[index])}`}>{item.results[index] ?? "—"}</span>)}</div></div><div className="mt-3 flex gap-3 text-[10px] text-white/50"><span>{item.wins} {t("برد", "wins")}</span><span>{item.draws} {t("مساوی", "draws")}</span><span>{Math.max(0, item.results.length - item.wins - item.draws)} {t("باخت", "losses")}</span></div>{item.fixtures.length > 0 && <ul className="mt-4 space-y-2">{item.fixtures.map((fixture,i) => <li key={fixture.fixtureId ?? i} className="flex items-center gap-2 rounded-xl border border-white/[.08] bg-white/[.025] px-3 py-2"><span className={`grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-black ${resultTone(fixture.result)}`}>{fixture.result ?? "—"}</span><div className="min-w-0 flex-1"><bdi className="block truncate text-xs font-bold">{fixture.opponent}</bdi><p className="mt-0.5 truncate text-[10px] text-white/45">{fixture.leagueCode && (language === "fa" ? getLeague(fixture.leagueCode)?.faName : getLeague(fixture.leagueCode)?.enName)} · {date(fixture.date,language)} · {fixture.venue === "home" ? t("میزبان", "Home") : t("مهمان", "Away")}</p></div><bdi dir="ltr" className="text-xs font-black tabular-nums">{num(fixture.goalsFor,language)}–{num(fixture.goalsAgainst,language)}</bdi></li>)}</ul>}</section>)}
    </div>
  </section>;
}

export function RivalryFormV2({form, ctx}: {form?: History["form"]; ctx: Context}) {
  const {t, language} = ctx;
  const data = (["home", "away"] as const).map(side => {
    const fixtures = form?.[side]?.fixtures ?? [];
    const results = (fixtures.length ? fixtures.map(f => f.result) : form?.[side]?.results ?? []).slice(-5);
    return {side, fixtures: [...fixtures].reverse(), results, wins: results.filter(r => r === "W").length, draws: results.filter(r => r === "D").length};
  });
  if (!data.some(item => item.results.length || item.fixtures.length)) return <Empty icon={Activity} title={t("فرم تیم‌ها در دسترس نیست", "Recent form unavailable")} />;
  const resultClass = (result?: string) => result === "W" ? "bg-emerald-300/20 text-emerald-200" : result === "D" ? "bg-amber-300/20 text-amber-200" : result === "L" ? "bg-rose-300/20 text-rose-200" : "bg-white/[.06] text-white/40";
  return <section className="w-full overflow-hidden rounded-[1.4rem] border border-white/[.1] bg-[#0d171c]">
    <header className="border-b border-white/[.1] bg-[radial-gradient(circle_at_50%_-30%,#284b40,#111b21_68%)] px-4 pb-5 pt-5 sm:px-7"><p className="text-[9px] font-semibold uppercase tracking-[.22em] text-emerald-300">{t("فرم تیم‌ها", "TEAM FORM")}</p><div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3" dir="ltr"><div className="flex min-w-0 items-center gap-2"><Crest team={ctx.home} language={language} /><div className="min-w-0"><p className="truncate text-sm font-semibold">{name(ctx.home,language)}</p><p className="text-[10px] text-white/45">{data[0].wins}W · {data[0].draws}D</p></div></div><div className="flex size-10 items-center justify-center rounded-full border border-emerald-300/25 bg-emerald-300/10 text-[10px] font-semibold text-emerald-200">VS</div><div className="flex min-w-0 items-center justify-end gap-2 text-right"><div className="min-w-0"><p className="truncate text-sm font-semibold">{name(ctx.away,language)}</p><p className="text-[10px] text-white/45">{data[1].wins}W · {data[1].draws}D</p></div><Crest team={ctx.away} language={language} /></div></div><p className="mt-4 text-center text-[10px] text-white/45">{t("پنج نتیجه اخیر هر تیم", "Each team’s last five results")}</p></header>
    <div className="grid lg:grid-cols-2 lg:divide-x lg:divide-white/[.08]" dir={language === "fa" ? "rtl" : "ltr"}>{data.map(item => <section key={item.side} className="min-w-0 p-4 sm:p-5"><div className="flex items-center justify-between gap-3"><h4 className="flex min-w-0 items-center gap-2 text-xs font-semibold"><Crest team={ctx[item.side]} language={language} /><span className="truncate">{name(ctx[item.side],language)}</span></h4><div className="flex gap-1">{[0,1,2,3,4].map(i => <span key={i} className={`grid min-w-7 place-items-center rounded-md px-1.5 py-1 text-[9px] font-semibold ${resultClass(item.results[i])}`}>{item.results[i] ?? "—"}</span>)}</div></div><div className="mt-4 space-y-1">{item.fixtures.length ? item.fixtures.map((fixture,i) => <div key={fixture.fixtureId ?? i} className="flex min-w-0 items-center gap-2 border-b border-white/[.07] py-2.5"><span className={`grid size-6 shrink-0 place-items-center rounded-md text-[9px] font-semibold ${resultClass(fixture.result)}`}>{fixture.result}</span><TeamCrest name={fixture.opponent} logo={fixture.opponentTeam?.logoUrl || (fixture.opponentTeam?.id ? `/api/team-logo/${fixture.opponentTeam.id}` : null)} className="!size-7 rounded-lg object-contain" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{fixture.opponent}</p><p className="truncate text-[10px] text-white/45">{fixture.leagueCode && (language === "fa" ? getLeague(fixture.leagueCode)?.faName : getLeague(fixture.leagueCode)?.enName)} · {date(fixture.date,language)} · {fixture.venue === "home" ? t("میزبان", "Home") : t("مهمان", "Away")}</p></div><bdi dir="ltr" className="text-xs font-semibold tabular-nums text-white/75">{num(fixture.goalsFor,language)}–{num(fixture.goalsAgainst,language)}</bdi></div>) : <p className="py-4 text-xs text-white/45">{t("جزئیات بازی‌ها در دسترس نیست", "Fixture details unavailable")}</p>}</div></section>)}</div>
  </section>;
}

export function HeadToHead({duel, meetings, ctx}: {duel?: History["duel"]; meetings: any[]; ctx: Context}) {
  const {t, language} = ctx;
  if (!duel && !meetings.length) return <Empty icon={Swords} title={t("سابقه تقابل در دسترس نیست","Head-to-head unavailable")} />;
  const record = duel ? [duel.homeWins, duel.draws, duel.awayWins] : [];
  const total = record.reduce((sum,value) => sum + value,0);
  return <div className="space-y-3">
    <Title icon={Swords}>{t("دیدارهای رودررو","Head-to-head")}</Title>
    {duel && <section className={panel + " bg-[linear-gradient(105deg,#193229,#111b20_51%,#19283a)] p-4 sm:p-5"}>
      <div dir="ltr" className="grid grid-cols-3 gap-1 text-center">
        {[ctx.home, null, ctx.away].map((team,i) => <div key={i} className="flex min-w-0 flex-col items-center justify-end gap-1.5">
          {team && <Crest team={team} language={language} />}
          <strong className="text-2xl font-black tabular-nums sm:text-3xl" style={{color:[colours[0],"#c4cbd2",colours[1]][i]}}>{num(record[i],language)}</strong>
          <bdi className="break-words text-xs font-semibold text-white/75">{team ? name(team,language) : t("مساوی","Draws")}</bdi>
        </div>)}
      </div>
      {total > 0 && <div className="mt-4"><SplitBar shares={record.map(value => value / total * 100)} colours={[colours[0],"#697c83",colours[1]]} /></div>}
      <p className="mt-2 text-xs text-white/60">{t("رکورد کلی ارائه‌دهنده","Provider aggregate record")}</p>
    </section>}
    {meetings.length > 0 && <section className={panel}>
      <div className="px-3 py-3 sm:px-4">
        <h4 className="text-sm font-bold">{t("دیدارهای آرشیو LowBlock","LowBlock archive meetings")}</h4>
        <p className="mt-1 text-xs text-white/60">{t("این فهرست بخشی از دیدارهای گذشته را پوشش می‌دهد.","This list covers part of the match history.")}</p>
      </div>
      <ul className="divide-y divide-white/[.07] border-t border-white/[.07]">
        {meetings.slice(0,10).map((match,i) => <li key={match.fixtureId ?? i} className="px-3 py-2.5 sm:px-4">
          <p className="mb-1.5 text-[10px] text-white/55">{date(match.date,language)}</p>
          <div dir="ltr" className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-xs font-semibold">
            <TeamName team={match.homeTeam ?? {}} language={language} />
            <strong className="rounded-lg border border-white/10 bg-black/20 px-2 py-1 text-sm tabular-nums">{num(match.homeGoals,language)} – {num(match.awayGoals,language)}</strong>
            <div className="flex justify-end text-right"><TeamName team={match.awayTeam ?? {}} language={language} /></div>
          </div>
        </li>)}
      </ul>
    </section>}
  </div>;
}

export function Standings({rows,updatedAt,standingType,ctx}: {rows: any[]; updatedAt?: string; standingType?: "league" | "mixed" | "cup_or_groups"; ctx: Context}) {
  const {t, language} = ctx;
  if (!rows.length) return <Empty icon={Trophy} title={t("جدول رسمی در دسترس نیست","Official standings unavailable")} />;
  const columns = [
    ["played", t("بازی","Played"), t("ب","P")],
    ["wins", t("برد","Wins"), t("بُ","W")],
    ["draws", t("مساوی","Draws"), t("م","D")],
    ["losses", t("باخت","Losses"), t("خ","L")],
    ["goalDifference", t("تفاضل گل","Goal difference"), t("تف","GD")],
    ["points", t("امتیاز","Points"), t("امتیاز","PTS")],
  ];
  return <section className={panel}>
    <div className="bg-[linear-gradient(110deg,#1d332c,#111b20)] px-3 py-3 sm:px-4">
      <Title icon={Trophy}>{t("جدول لیگ","League standings")}</Title>
      {updatedAt && <p className="mt-1 text-xs text-white/55">{t("آخرین به‌روزرسانی","Last updated")} · {date(updatedAt,language,true)}</p>}
    </div>
    <div className="overflow-x-auto border-t border-white/10" tabIndex={0} role="region" aria-label={t("جدول قابل پیمایش","Scrollable league table")}>
      <table className="w-full min-w-[28rem] border-collapse text-start text-xs">
        <thead className="bg-black/15 text-white/60">
          <tr>
            <th scope="col" className="px-2 py-2 text-center">#</th>
            <th scope="col" className="px-2 py-2 text-start">{t("تیم","Club")}</th>
            {columns.map(([key,label,short]) => <th scope="col" key={key} title={label} aria-label={label} className="whitespace-nowrap px-2 py-2 text-center">{short}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[.07]">
          {[...rows].sort((a,b) => a.rank - b.rank).map((row,i) => {
            const active = row.team?.id != null && [ctx.home,ctx.away].some(team => team.id != null && String(team.id) === String(row.team.id));
            return <tr key={row.team?.id ?? i} className={active ? "bg-emerald-300/[.10]" : "odd:bg-white/[.025]"}>
              <td className="px-2 py-2.5 text-center font-bold tabular-nums">{num(row.rank,language)}</td>
              <th scope="row" className={"min-w-28 px-2 py-2.5 text-start font-semibold " + (active ? "text-emerald-200" : "")}>
                <TeamName team={row.team ?? {}} language={language} />
                {active && <span className="sr-only">{t("تیم مسابقه","Match team")}</span>}
              </th>
              {columns.map(([key]) => <td key={key} className={"px-2 py-2.5 text-center tabular-nums " + (key === "points" ? "bg-black/15 font-black text-emerald-200" : "text-white/75")}>{num(row[key],language)}</td>)}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </section>;
}

/** Full-width match standings view. The first four columns remain visible on
 * narrow screens while the extended metrics can be explored horizontally. */
export function MatchStandings({rows,updatedAt,standingType,ctx}: {rows: any[]; updatedAt?: string; standingType?: "league" | "mixed" | "cup_or_groups"; ctx: Context}) {
  const {t, language} = ctx;
  if (!rows.length) return <Empty icon={Trophy} title={t("جدول رسمی در دسترس نیست", "Official standings unavailable")} />;
  const columns = [
    ["played", t("بازی", "Played"), "P"], ["points", t("امتیاز", "Points"), "PTS"],
    ["wins", t("برد", "Wins"), "W"], ["draws", t("مساوی", "Draws"), "D"], ["losses", t("باخت", "Losses"), "L"],
    ["goalsFor", t("گل‌های زده", "Goals scored"), "GF"], ["goalsAgainst", t("گل‌های خورده", "Goals conceded"), "GA"], ["goalDifference", t("تفاضل گل", "Goal difference"), "GD"],
  ];
  const formLabel = t("فرم پنج بازی اخیر در این رقابت", "Last five in this competition");
  return <section className="w-full min-w-0 overflow-hidden bg-[#0f191d]">
    <div className="border-b border-white/[.14] bg-[linear-gradient(110deg,#172b25,#101a1f)] px-3 py-3 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <Title icon={Trophy}>{standingType === "league" ? t("جدول لیگ", "League standings") : t("جدول رقابت", "Competition standings")}</Title>
        {updatedAt && <p className="shrink-0 text-[10px] font-medium text-white/55 sm:text-xs">{t("آخرین به‌روزرسانی", "Last updated")} · {date(updatedAt,language,true)}</p>}
      </div>
    </div>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("جدول قابل پیمایش", "Scrollable standings table")}>
      <table className="w-full min-w-[38rem] table-fixed border-collapse text-start text-[11px]">
        <caption className="sr-only">{formLabel}</caption>
        <colgroup>
          <col className="w-8" />
          <col className="w-28" />
          {columns.map(([key]) => <col key={key} className="w-10" />)}
          <col className="w-16" />
        </colgroup>
        <thead className="bg-[#142229] text-white/60"><tr>
          <th scope="col" className="px-2 py-2 text-center">#</th>
          <th scope="col" className="px-2 py-2 text-start">{t("تیم", "Club")}</th>
          {columns.map(([key,label,short]) => <th scope="col" key={key} title={label} aria-label={label} className="whitespace-nowrap px-2 py-2 text-center">{short}</th>)}
          <th scope="col" title={formLabel} aria-label={formLabel} className="whitespace-nowrap px-3 py-3 text-center">{t("فرم", "Form")}</th>
        </tr></thead>
        <tbody className="divide-y divide-white/[.07]">{[...rows].sort((a,b) => a.rank - b.rank).map((row,i) => {
          const active = row.team?.id != null && [ctx.home,ctx.away].some(team => team.id != null && String(team.id) === String(row.team.id));
          const form = Array.isArray(row.form) ? row.form.slice(-5) : [];
          return <tr key={row.team?.id ?? i} className={active ? "bg-emerald-300/[.10]" : "odd:bg-white/[.025]"}>
            <td className={(active ? "bg-[#16372b] " : "") + "px-2 py-1.5 text-center font-bold tabular-nums text-white/80"}>{num(row.rank,language)}</td>
            <th scope="row" className={(active ? "text-emerald-200 " : "") + "max-w-28 truncate px-2 py-1.5 text-start font-semibold"}><span className="flex min-w-0 items-center gap-1.5"><TeamCrest name={name(row.team ?? {},language)} logo={row.team?.logoUrl || row.team?.logo || (row.team?.id ? `/api/team-logo/${row.team.id}` : null)} className="!size-5 shrink-0 rounded-md object-contain" /><bdi className="min-w-0 truncate">{name(row.team ?? {},language)}</bdi></span></th>
            {columns.map(([key]) => <td key={key} className={"px-2 py-1.5 text-center tabular-nums " + (key === "points" ? "font-black text-emerald-200" : "text-white/75")}>{num(row[key],language)}</td>)}
            <td className="px-2 py-1.5"><div className="flex justify-center gap-1" aria-label={formLabel}>{[0,1,2,3,4].map(index => { const result = String(form[index] ?? "").toUpperCase(); const colour = result === "W" ? "bg-emerald-400" : result === "D" ? "bg-amber-300" : result === "L" ? "bg-rose-400" : "bg-white/15"; return <span key={index} title={result || "—"} className={`size-2 rounded-full ${colour}`} />; })}</div></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}
