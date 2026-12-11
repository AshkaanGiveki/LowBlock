"use client";

import Image from "next/image";
import Link from "next/link";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronLeft, Play, Radio, Shield } from "lucide-react";
import { TeamCrest } from "./TeamCrest";
import { PitchLineup } from "./PitchLineup";
import { MatchReplay } from "./MatchReplay";
import { date, Empty, RivalryFormV2, CompactEditorialIncidents, HeadToHead, MatchStats, name, num, MatchStandings, type Context } from "./MatchDetailPanels";
import { getLeague } from "@/lib/football/leagues";
import { liveMatchMinute, matchPhase } from "@/lib/football/intelligence/presentation";
import type { MatchIntel, Section } from "./MatchIntelligence";

const tabs = [
  { id: "predictions", fa: "پیش‌بینی‌ها", en: "Predictions" },
  { id: "stats", fa: "آمار", en: "Stats" },
  { id: "timeline", fa: "رویدادها", en: "Incidents" },
  { id: "lineups", fa: "ترکیب‌ها", en: "Lineups" },
  { id: "replay", fa: "بازپخش", en: "Replay" },
  { id: "h2h", fa: "تقابل‌ها", en: "H2H" },
  { id: "form", fa: "فرم تیم‌ها", en: "Form" },
  { id: "standings", fa: "جدول لیگ", en: "Standings" },
] as const;

type Props = {
  match: any;
  info: MatchIntel | null;
  selected: Section;
  onSelect: (section: Section) => void;
  loading: boolean;
  error: boolean;
  lastChecked: number | null;
  language: Context["language"];
  t: Context["t"];
  onClose?: () => void;
  editor?: ReactNode;
  predictions: ReactNode;
};

export function MatchCentreView({ match, info, selected, onSelect, loading, error, lastChecked, language, t, onClose, editor, predictions }: Props) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const inModal = Boolean(onClose);
  useLayoutEffect(() => {
    if (inModal && panel.current) panel.current.scrollTop = 0;
  }, [inModal, selected]);
  const ctx: Context = { language, t, home: match?.homeTeam ?? {}, away: match?.awayTeam ?? {} };
  const live = info?.live;
  const provider = info?.historical?.providerHistory;
  // Provider history is preferred when available, but the persisted LowBlock
  // archive already contains the same team's last five finished fixtures
  // across every competition. Merge per side so one missing provider side
  // never makes the Form tab look empty.
  const localForm = info?.historical?.local?.form;
  const formSide = (providerSide: any, localSide: any[] | undefined) => {
    const hasProviderData = Boolean(providerSide?.fixtures?.length || providerSide?.results?.length);
    if (hasProviderData) return providerSide;
    const fixtures = localSide ?? [];
    return { fixtures, results: fixtures.map((fixture: any) => fixture.result), position: null };
  };
  const form = {
    home: formSide(provider?.form?.home, localForm?.home),
    away: formSide(provider?.form?.away, localForm?.away),
  };
  const status = String(live?.score?.status || match?.status || "SCHEDULED").toUpperCase();
  const phase = matchPhase(status);
  const age = live?.updatedAt ? Date.now() - new Date(live.updatedAt).getTime() : null;
  const stale = phase === "live" && (age === null || !Number.isFinite(age) || age > 120_000);
  const scoreHome = live?.score?.home ?? match?.homeGoals;
  const scoreAway = live?.score?.away ?? match?.awayGoals;
  const penHome = live?.score?.penalties?.home ?? match?.homePenaltyGoals;
  const penAway = live?.score?.penalties?.away ?? match?.awayPenaltyGoals;
  const elapsed = liveMatchMinute(status, live?.score ? live.score.elapsed : match?.elapsed);
  const statusLabel = phase === "finished" ? t("پایان مسابقه", "Full time")
    : phase === "other" ? status === "POSTPONED" ? t("به تعویق افتاده", "Postponed") : t("مسابقه متوقف شده", "Match unavailable")
    : phase === "live" ? ["PAUSED", "HT", "BREAK"].includes(status) ? t("وقفه", "Break") : status === "SUSPENDED" ? t("متوقف", "Suspended") : t("زنده", "Live")
    : t("پیش از بازی", "Pre-match");
  const competition = getLeague(match?.leagueCode);
  const competitionName = language === "fa" ? competition?.faName : competition?.enName;
  const sourceNotice = error ? t("ارتباط موقتاً قطع است؛ آخرین اطلاعات نمایش داده می‌شود.", "Connection interrupted. Showing last known information.")
    : loading && !live ? t("در حال دریافت اطلاعات مسابقه", "Loading match information")
    : stale ? t("داده زنده موجود نیست یا قدیمی است.", "Live snapshot is missing or stale.")
    : null;
  const control = "grid size-9 shrink-0 place-items-center rounded-full bg-white/[.075] text-white transition-colors hover:bg-white/[.14] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300 sm:size-10";
  const meetings = info?.historical?.local?.h2h ?? info?.historical?.h2h ?? [];
  const standings = info?.historical?.standingsVerified ? info.historical.standings ?? [] : [];
  const events = live?.incidents ?? [];
  const panelLoading = loading && (!live || ["h2h", "form", "standings"].includes(selected));
  const activeTab = tabs.find(tab => tab.id === selected);

  const incompleteEvents = live?.quality?.incidents && live.quality.incidents.state !== "verified" &&
    (matchPhase(match?.status) === "finished" || live.quality.incidents.state === "incomplete");
  let content: ReactNode;
  switch (selected) {
    case "stats":
      content = <MatchStats groups={live?.stats ?? []} ctx={ctx} />;
      break;
    case "timeline":
      content = <CompactEditorialIncidents events={events} ctx={ctx} />;
      break;
    case "lineups":
      content = <PitchLineup lineups={live?.lineups} match={match ?? {}} language={language} t={t} incidents={events} />;
      break;
    case "replay":
      content = phase === "finished" && events.length && match ? (
        <MatchReplay match={match} eventsVerified={live?.quality?.incidents.state === "verified" || matchPhase(match.status) !== "finished"} incidents={events} language={language} t={t} />
      ) : <Empty icon={Play} title={t("بازپخش موجود نیست", "Replay unavailable")}
        description={t("بازپخش پس از پایان مسابقه و در صورت ثبت رویدادها نمایش داده می‌شود.", "Replay is available after full time when match events have been recorded.")} />;
      break;
    case "h2h":
      content = <HeadToHead duel={provider?.duel} meetings={meetings} ctx={ctx} />;
      break;
    case "form":
      content = <RivalryFormV2 form={form} ctx={ctx} />;
      break;
    case "standings":
      content = <MatchStandings rows={standings} updatedAt={info?.historical?.standingsUpdatedAt} standingType={info?.historical?.standingType} ctx={ctx} />;
      break;
  }

  return <section dir={language === "fa" ? "rtl" : "ltr"} lang={language} aria-label="Match Intelligence" data-testid="match-centre"
    className={"min-w-0 overflow-hidden bg-[#0b1115] text-white " + (inModal ? "flex h-full flex-col" : "rounded-[1.4rem] border border-white/[.12] shadow-[0_20px_70px_rgba(0,0,0,.28)]")}>
    <header data-testid="match-score-header" className="shrink-0 bg-[radial-gradient(ellipse_at_50%_0%,#19252c_0%,#0d1419_62%)] px-3 pt-3 sm:px-5 sm:pt-4">
      <div className="relative flex items-center justify-start">
        {onClose ? <button type="button" onClick={onClose} data-match-close aria-label={t("بستن", "Close")} className={control}>
          <ChevronLeft size={21} className="rtl:rotate-180" />
        </button> : <Link href="/matches" prefetch={false} aria-label={t("بازگشت به مسابقه‌ها","Back to matches")} className={control}>
          <ChevronLeft size={21} className="rtl:rotate-180" />
        </Link>}
        <div dir="ltr" className="absolute left-1/2 flex -translate-x-1/2 items-center justify-center gap-1.5 text-xl font-black tracking-tight sm:text-2xl">
          <Image src="/lowblock.png" alt="" width={32} height={32} className="size-7 object-contain sm:size-8" />
          <span>LowBlock</span>
        </div>
      </div>
      <span className="sr-only">MATCH INTELLIGENCE</span>

      {match && <div dir="ltr" className="mx-auto mt-3 grid w-full max-w-[38rem] grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)_minmax(0,1fr)] items-end gap-1 text-center sm:mt-4 sm:gap-3">
        {(["home","score","away"] as const).map(slot => slot === "score" ? (
          <div key={slot} className="min-w-0 self-center">
            {competitionName && <bdi className="block text-xs leading-tight text-[#b8c2ca] sm:text-sm">{competitionName}</bdi>}
            <div className="mt-1 flex min-h-9 items-center justify-center gap-1.5 border-x border-white/20 text-[clamp(1.5rem,6.6vw,2.7rem)] font-black leading-none tabular-nums sm:gap-2.5">
              {phase === "scheduled" && scoreHome == null && scoreAway == null
                ? <span className="text-lg text-white/65 sm:text-2xl">VS</span>
                : <><span>{num(scoreHome,language)}</span><span className="text-white/70">–</span><span>{num(scoreAway,language)}</span></>}
            </div>
            <bdi className={"mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-tight sm:gap-1.5 sm:px-2 sm:text-xs " +
              (phase === "live" && !stale && !error ? "border-[#52ef84]/35 bg-[#176138]/35 text-[#74f29a]" : "border-white/10 bg-white/5 text-white/70")}>
              {phase === "live" && <span aria-hidden="true" className={"size-1.5 shrink-0 rounded-full " + (!stale && !error ? "bg-[#65f498] motion-safe:animate-pulse" : "bg-white/35")} />}
              <span>{phase === "scheduled" ? date(match.kickoffAt,language,true) || statusLabel : statusLabel}</span>
              {elapsed !== null && <span data-testid="match-live-minute" dir="ltr" className="rounded-full bg-emerald-300/15 px-2 py-0.5 font-bold tabular-nums text-emerald-200">{num(elapsed,language)}′</span>}
            </bdi>
            {penHome != null && penAway != null && <p className="mt-1 text-[10px] text-white/70">{t("پنالتی","Pens")} <bdi dir="ltr">{num(penHome,language)} – {num(penAway,language)}</bdi></p>}
          </div>
        ) : (
          <div key={slot} className="flex min-w-0 flex-col items-center gap-1.5 sm:gap-2">
            <TeamCrest name={name(ctx[slot],language)} logo={ctx[slot].logoUrl || ctx[slot].logo}
              className="!size-11 !rounded-full border border-white/40 bg-[#19252e] p-0.5 shadow-[0_3px_10px_#0008] sm:!size-16" />
            <bdi className="min-w-0 max-w-full break-words text-xs font-bold leading-tight sm:text-base">{name(ctx[slot],language)}</bdi>
          </div>
        ))}
      </div>}

      <div role="status" className={sourceNotice ? "mt-2 flex items-center justify-center gap-1.5 text-center text-[10px] leading-4 text-white/65" : "sr-only"}>
        {sourceNotice && <Radio size={12} aria-hidden="true" className="shrink-0" />}
        {sourceNotice ?? (lastChecked ? t("داده ذخیره‌شده LowBlock","LowBlock cached match data") : t("اطلاعات مسابقه","Match information"))}
      </div>
    </header>
    <nav aria-label={t("بخش‌های مسابقه","Match sections")} className="min-w-0 shrink-0 overflow-x-auto border-b border-white/[.16] bg-[#0d1419] px-1 pt-2 [scrollbar-color:#41534c_transparent] [scrollbar-width:thin] sm:px-4">
      <div className="mx-auto flex w-max min-w-full justify-between sm:min-w-[min(100%,42rem)]">
        {tabs.map(({id: tab, fa, en}) => (
          <button key={tab} type="button" data-section={tab} aria-pressed={selected === tab} aria-controls={id+"-panel"}
            onClick={event => {
              onSelect(tab);
              event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
            className={"relative flex min-h-11 shrink-0 flex-1 items-center justify-center whitespace-nowrap px-3 pb-2.5 pt-2 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-300 sm:px-4 sm:text-sm " +
              (selected === tab ? "font-bold text-white" : "font-medium text-[#b2bbc6] hover:text-white")}>
            {t(fa,en)}
            {selected === tab && <span aria-hidden="true" className="absolute inset-x-1.5 bottom-0 h-[3px] rounded-t-full bg-[#63f58a] sm:inset-x-2.5" />}
          </button>
        ))}
      </div>
    </nav>
    <div ref={panel} id={id+"-panel"} data-testid="match-centre-panel"
      tabIndex={inModal ? 0 : undefined}
      role={inModal ? "region" : undefined}
      aria-label={inModal && activeTab ? t(activeTab.fa, activeTab.en) : undefined}
      className={(inModal ? "min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-emerald-300 " : "min-h-[18rem] ") +
        (selected === "lineups" || selected === "standings" ? "px-0 py-0" : "p-3 sm:p-5")}
      aria-busy={selected !== "predictions" && panelLoading}>
      {editor && <div hidden={selected !== "predictions"} className="mb-3">{editor}</div>}
      {incompleteEvents && ["timeline", "lineups", "replay"].includes(selected) && <p role="status" className="mb-3 rounded-xl border border-amber-300/15 bg-amber-300/5 px-4 py-3 text-xs leading-6 text-amber-100/80">{t("رویدادهای مسابقه در حال تکمیل و بررسی هستند.", "Match events are being recovered and verified.")}</p>}
      {selected === "predictions" ? predictions : panelLoading ? (
        <p role="status" className="rounded-2xl border border-white/10 p-6 text-center text-sm text-white/65">{t("در حال دریافت اطلاعات مسابقه", "Loading match information")}</p>
      ) : <div key={selected} className={selected === "standings" ? "w-full" : ""}>{content ?? <Empty icon={Shield} title={t("اطلاعات در دسترس نیست","Match information unavailable")} />}</div>}
    </div>
  </section>;
}
