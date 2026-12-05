"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Target } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { UserAvatar } from "@/components/UserAvatar";
import { formatNumber } from "@/lib/text";
import { MatchCentreView } from "./MatchCentreView";
import { useMatchIntelligence, type MatchIntel, type Section } from "./MatchIntelligence";

type AnalyticsData = {
  match: any;
  locked: boolean;
  liveDetails?: (NonNullable<MatchIntel["live"]> & { lastUpdateAt?: number | null }) | null;
  total: number;
  averagePoints: number;
  distribution: { score: string; count: number }[];
  users: {
    userId: string;
    username?: string;
    avatarUrl?: string;
    isDefendingChampion?: boolean;
    homeGoals?: number | null;
    awayGoals?: number | null;
    points?: number | null;
  }[];
  intelligenceEnabled?: boolean;
};

type ContentProps = {
  matchId: string;
  clubId?: string;
  initialMatch?: any;
  showIntelligence?: boolean;
  onClose?: () => void;
  renderPrediction?: (match: any, onSaved: () => void) => ReactNode;
};

export function MatchAnalytics(props: ContentProps & { onClose: () => void }) {
  const { language, t } = useLanguage();
  const reduceMotion = useReducedMotion();
  const [visible, setVisible] = useState(true);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dialog = useRef<HTMLElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    dialog.current?.querySelector<HTMLElement>("[data-match-close]")?.focus({ preventScroll: true });
    return () => {
      clearTimeout(closeTimer.current);
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);

  const close = () => {
    if (closeTimer.current) return;
    setVisible(false);
    closeTimer.current = setTimeout(props.onClose, reduceMotion ? 0 : 240);
  };

  return (
    <AnimatePresence>
      {visible && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center" onClick={event => event.stopPropagation()}>
          <motion.div aria-hidden="true" onClick={close}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
          <motion.section ref={dialog} role="dialog" aria-modal="true" aria-label={t("جزئیات مسابقه", "Match details")}
            dir={language === "fa" ? "rtl" : "ltr"}
            onKeyDown={event => {
              if (event.key === "Escape") close();
              if (event.key !== "Tab") return;
              const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select, [tabindex='0']"))
                .filter(control => control.getClientRects().length > 0);
              const first = controls[0], last = controls.at(-1);
              if (event.shiftKey && document.activeElement === first && last) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last && first) {
                event.preventDefault();
                first.focus();
              }
            }}
            initial={reduceMotion ? false : { y: "100%" }} animate={{ y: 0 }} exit={{ y: reduceMotion ? 0 : "100%" }}
            transition={{ duration: reduceMotion ? 0 : .23 }}
            className="relative max-h-[94dvh] min-h-[65dvh] w-full max-w-[46rem] overflow-y-auto overscroll-contain rounded-t-[1.4rem] border border-white/10 bg-[#0b1115] text-white shadow-2xl">
            <MatchAnalysisContent {...props} onClose={close} />
          </motion.section>
        </div>
      )}
    </AnimatePresence>
  );
}

export function MatchAnalysisContent(props: ContentProps) {
  return <MatchAnalysisSession key={JSON.stringify([props.matchId, props.initialMatch?.provider, props.clubId])} {...props} />;
}

function MatchAnalysisSession({ matchId, clubId, initialMatch, showIntelligence, onClose, renderPrediction }: ContentProps) {
  const { language, t } = useLanguage();
  const [selected, setSelected] = useState<Section>("predictions");
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [revision, setRevision] = useState(0);
  const [predictionsError, setPredictionsError] = useState(false);
  const provider = initialMatch?.provider;
  const refreshPredictions = () => {
    setPredictionsError(false);
    setRevision(value => value + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ includePredictions: "true" });
    if (clubId) params.set("clubId", clubId);
    if (provider) params.set("provider", provider);

    async function load() {
      try {
        const response = await fetch("/api/matches/" + encodeURIComponent(matchId) + "/analytics?" + params, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Predictions unavailable");
        const result: AnalyticsData = await response.json();
        if (!controller.signal.aborted) {
          setData(result);
          setPredictionsError(false);
        }
      } catch {
        if (!controller.signal.aborted) setPredictionsError(true);
      }
    }

    void load();
    return () => controller.abort();
  }, [matchId, provider, clubId, revision]);

  const baseMatch = data?.match ?? initialMatch;
  const intelligenceEnabled = showIntelligence ?? data?.intelligenceEnabled;
  const { info, error, lastChecked, loading } = useMatchIntelligence(matchId, baseMatch,
    intelligenceEnabled === true ? "intelligence" : data ? "live" : null);
  const liveDetails = data?.liveDetails;
  const live = info?.live ?? (liveDetails ? {
    ...liveDetails,
    updatedAt: liveDetails.lastUpdateAt ? new Date(liveDetails.lastUpdateAt).toISOString() : null,
  } : null);
  const match = baseMatch && {
    ...baseMatch, ...info?.match,
    homeTeam: { ...baseMatch.homeTeam, ...info?.match?.homeTeam },
    awayTeam: { ...baseMatch.awayTeam, ...info?.match?.awayTeam },
    homeGoals: live?.score?.home ?? info?.match?.homeGoals ?? baseMatch.homeGoals,
    awayGoals: live?.score?.away ?? info?.match?.awayGoals ?? baseMatch.awayGoals,
    homePenaltyGoals: live?.score?.penalties?.home ?? info?.match?.homePenaltyGoals ?? baseMatch.homePenaltyGoals,
    awayPenaltyGoals: live?.score?.penalties?.away ?? info?.match?.awayPenaltyGoals ?? baseMatch.awayPenaltyGoals,
    status: live?.score?.status ?? info?.match?.status ?? baseMatch.status,
    elapsed: live?.score?.elapsed ?? info?.match?.elapsed ?? baseMatch.elapsed,
  };
  const displayInfo: MatchIntel | null = info || live ? { ...info, match, live, availability: info?.availability ?? {} } : null;
  const kickoffAt = match?.kickoffAt;

  // Fetch newly visible community picks at kickoff. The API remains responsible for locking them.
  useEffect(() => {
    if (!data || data.locked) return;
    const untilKickoff = new Date(kickoffAt).getTime() - Date.now();
    if (!(untilKickoff > 0 && untilKickoff < 2_147_000_000)) return;
    const timer = setTimeout(() => setRevision(value => value + 1), untilKickoff + 100);
    return () => clearTimeout(timer);
  }, [data, kickoffAt]);

  return <MatchCentreView match={match} info={displayInfo} selected={selected} onSelect={setSelected}
    loading={loading || (!data && !predictionsError)} error={error} lastChecked={lastChecked} language={language} t={t} onClose={onClose}
    editor={match && renderPrediction?.(match, refreshPredictions)}
    predictions={
      <div className="space-y-3">
        {predictionsError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/20 bg-amber-200/5 p-3 text-xs">
          <p>{t("دریافت پیش‌بینی‌ها انجام نشد.", "Predictions could not be loaded.")}</p>
          <button type="button" className="rounded-full bg-white/10 px-3 py-1.5 font-bold hover:bg-white/15" onClick={refreshPredictions}>{t("دوباره تلاش کنید", "Try again")}</button>
        </div>}
        {data ? <PredictionsView data={data} language={language} t={t} /> : !predictionsError && <p role="status" className="rounded-2xl border border-white/10 p-6 text-center text-sm text-white/65">{t("در حال دریافت پیش‌بینی‌ها…", "Loading predictions…")}</p>}
      </div>
    } />;
}

function PredictionsView({ data, language, t }: { data: AnalyticsData; language: "fa" | "en"; t: (fa: string, en: string) => string }) {
  const n = (value: number) => formatNumber(value, language, { maximumFractionDigits: 1 });
  const score = (value: string) => value.split("-").map(Number).map(n).join(" – ");
  const users = [...data.users].sort((a, b) => (b.points ?? -1) - (a.points ?? -1));
  const top = data.distribution[0];
  const metrics = [
    { title: t("بازیکنان", "Players"), value: n(data.total) },
    { title: t("محبوب‌ترین نتیجه", "Top pick"), value: data.locked && top ? score(top.score) : "–" },
    { title: t("میانگین امتیاز", "Average points"), value: data.locked && data.total > 0 ? n(data.averagePoints) : "–" },
  ];

  return <div className="space-y-3">
    <section className="overflow-hidden rounded-[1.4rem] border border-emerald-300/15 bg-[radial-gradient(ellipse_at_100%_0%,#1b372a,transparent_72%)] bg-[#111b20]">
      <div className="flex items-center gap-2.5 px-4 py-4 sm:px-5">
        <Target size={19} className="shrink-0 text-emerald-300" />
        <h3 className="font-bold">{t("پیش‌بینی کاربران", "Community predictions")}</h3>
      </div>
      <dl className="grid grid-cols-3 divide-x divide-white/10 border-t border-white/10 bg-black/15 rtl:divide-x-reverse">
        {metrics.map(metric => <div key={metric.title} className="flex min-w-0 flex-col gap-1 px-2 py-3 text-center sm:px-4">
          <dd dir="ltr" className="order-first text-xl font-black tabular-nums text-emerald-200 sm:text-2xl">{metric.value}</dd>
          <dt className="text-[11px] leading-tight text-white/65">{metric.title}</dt>
        </div>)}
      </dl>
      {!data.locked && <p className="border-t border-white/10 px-4 py-3 text-xs text-white/65">{t("نتیجه‌های پیش‌بینی‌شده پس از شروع مسابقه نمایش داده می‌شوند.", "Score picks are revealed at kickoff.")}</p>}
    </section>
    {data.locked && data.distribution.length > 0 && <section className="rounded-[1.4rem] border border-white/10 bg-[#111b20] p-4 sm:p-5">
      <h3 className="mb-4 text-sm font-bold">{t("توزیع نتایج", "Score distribution")}</h3>
      <ul className="space-y-2.5">
        {data.distribution.map(item => {
          const share = item.count / Math.max(data.total, 1);
          return <li key={item.score} className="grid grid-cols-[3.4rem_1fr_auto] items-center gap-2.5 text-xs">
            <bdi dir="ltr" className="rounded-md bg-white/5 px-1 py-1.5 text-center font-bold tabular-nums">{score(item.score)}</bdi>
            <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-emerald-400" style={{width: share * 100 + "%"}} /></span>
            <bdi className="min-w-8 text-end tabular-nums text-white/70">{formatNumber(share, language, {style: "percent"})}</bdi>
          </li>;
        })}
      </ul>
    </section>}
    <section className="overflow-hidden rounded-[1.4rem] border border-white/10 bg-[#111b20]">
      <h3 className="px-4 py-3 text-sm font-bold">{t("بازیکنان", "Players")}</h3>
      {users.length ? <ul className="divide-y divide-white/[.07] border-t border-white/[.07]">
        {users.map(user => (
          <li key={user.userId} className="flex min-w-0 items-center gap-3 px-4 py-2.5">
            <UserAvatar name={user.username ?? t("بازیکن", "Player")} avatarUrl={user.avatarUrl} isDefendingChampion={user.isDefendingChampion} className="size-8 text-xs" />
            <bdi className="min-w-0 flex-1 truncate text-sm font-semibold">{user.username ?? t("بازیکن", "Player")}</bdi>
            {data.locked && user.homeGoals != null && user.awayGoals != null &&
              <bdi dir="ltr" className="rounded-md bg-white/5 px-2 py-1 text-xs tabular-nums">{n(user.homeGoals)} – {n(user.awayGoals)}</bdi>}
            {data.locked && user.points != null &&
              <span className="text-xs font-bold text-emerald-200">{n(user.points)} {t("امتیاز", "pts")}</span>}
          </li>
        ))}
      </ul> : <p className="border-t border-white/[.07] px-4 py-6 text-sm text-white/60">{t("هنوز پیش‌بینی‌ای ثبت نشده است.", "No predictions yet.")}</p>}
    </section>
  </div>;
}
