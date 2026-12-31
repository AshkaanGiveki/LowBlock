"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Check, Globe2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { isFeaturedFixture, LEAGUES } from "@/lib/football/leagues";
import { MatchAnalyticsCard } from "@/components/MatchAnalyticsCard";
import { MatchEmptyState } from "@/components/MatchEmptyState";
import { matchTabFor, type MatchTab } from "@/lib/football/matchState";
import { useLanguage, T } from "@/components/LanguageProvider";
import Link from "next/link";
import { ArrowLeft, SlidersHorizontal } from "lucide-react";
import { formatNumber } from "@/lib/text";

type Match = React.ComponentProps<typeof MatchAnalyticsCard>["match"] & {
  leagueCode: string;
  featuredNationalFixture?: boolean;
};
type Tab = MatchTab;
type Cursor = {
  globalPriority: 0 | 1;
  kickoffAt: string;
  providerMatchId: string;
} | null;
type MatchPage = {
  matches: Match[];
  predictions: Record<string, { homeGoals: number; awayGoals: number }>;
  nextCursor: Cursor;
  hasMore: boolean;
};

function encodeCursor(cursor: Exclude<Cursor, null>) {
  return btoa(JSON.stringify(cursor));
}
function isGlobal(code: string) {
  return Boolean(
    LEAGUES.find((league) => league.code === code)?.globalLeaderboard,
  );
}

export function MatchesView({
  matches: initialMatches,
  predictions: initialPredictions,
  nextCursor: initialCursor,
  hasMore: initialHasMore,
  initialSelectedLeagues = [],
  initialShowAllMatches = false,
  focusMatchId,
  initialTab = "open",
}: {
  matches: Match[];
  predictions: Record<string, { homeGoals: number; awayGoals: number }>;
  nextCursor?: Cursor;
  hasMore?: boolean;
  initialSelectedLeagues?: string[];
  initialShowAllMatches?: boolean;
  focusMatchId?: string;
  initialTab?: Tab;
}) {
  const { t, language } = useLanguage();
  const pathname = usePathname();
  const router = useRouter();
  const [matches, setMatches] = useState<Match[]>(initialMatches);
  const [predictions, setPredictions] = useState(initialPredictions);
  const [nextCursor, setNextCursor] = useState<Cursor>(initialCursor ?? null);
  const [hasMore, setHasMore] = useState(initialHasMore ?? false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [selected, setSelected] = useState<string[]>(initialSelectedLeagues);
  const [showAllMatches, setShowAllMatches] = useState(initialShowAllMatches);
  const [tab, setTab] = useState<Tab>(initialTab);
  const loadLock = useRef(false);
  const loadedPages = useRef(1);
  const loadSentinel = useRef<HTMLDivElement>(null);
  const availableLeagues = useMemo(
    () =>
      LEAGUES.filter((league) =>
        matches.some((match) => match.leagueCode === league.code),
      ),
    [matches],
  );
  const filtered = useMemo(() => {
    return matches
      .filter(
        (match) =>
          match.status !== "POSTPONED" &&
          (showAllMatches ||
            selected.includes(match.leagueCode) ||
            match.featuredNationalFixture === true ||
            isFeaturedFixture(
              match.leagueCode,
              match.homeTeam.name,
              match.awayTeam.name,
            )) &&
          matchTabFor(match, now) === tab,
      )
      .sort(
        (a, b) =>
          Number(!isGlobal(a.leagueCode)) - Number(!isGlobal(b.leagueCode)) ||
          (tab === "started" ? -1 : 1) * (new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime()) ||
          a.providerMatchId.localeCompare(b.providerMatchId),
      );
  }, [matches, selected, showAllMatches, tab, now]);
  const savePreference = useCallback(async (payload: object) => {
    await fetch("/api/tournament-preferences", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
  }, []);
  const toggleLeague = (code: string) => {
    setShowAllMatches(false);
    setSelected((current) =>
      current.includes(code)
        ? current.filter((value) => value !== code)
        : [...current, code],
    );
    void savePreference({ showAllMatches: false });
  };
  const showAll = () => {
    setShowAllMatches(true);
    void savePreference({ showAllMatches: true });
  };
  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || loadLock.current) return;
    loadLock.current = true;
    setLoadingMore(true);
    setLoadError(false);
    try {
      const params = new URLSearchParams({
        cursor: encodeCursor(nextCursor),
        limit: "30",
      });
      const response = await fetch(`/api/matches?${params.toString()}`, {
        cache: "no-store",
      });
      if (!response.ok) throw new Error("matches unavailable");
      const page = (await response.json()) as MatchPage;
      setMatches((current) => {
        const byId = new Map(
          current.map((match) => [match.providerMatchId, match]),
        );
        for (const match of page.matches)
          byId.set(match.providerMatchId, match);
        return [...byId.values()];
      });
      setPredictions((current) => ({ ...current, ...page.predictions }));
      loadedPages.current += 1;
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch {
      setLoadError(true);
    } finally {
      loadLock.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, nextCursor]);
  const refreshMatches = useCallback(async () => {
    if (loadLock.current) return;
    loadLock.current = true;
    try {
      const matchesById = new Map<string, Match>();
      const predictionsById: MatchPage["predictions"] = {};
      let cursor: Cursor = null;
      let more = false;
      let pagesFetched = 0;
      for (let index = 0; index < loadedPages.current; index += 1) {
        const params = new URLSearchParams({ limit: "30" });
        if (cursor) params.set("cursor", encodeCursor(cursor));
        const response = await fetch(`/api/matches?${params.toString()}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) return;
        const page: MatchPage = await response.json();
        for (const match of page.matches) matchesById.set(match.providerMatchId, match);
        Object.assign(predictionsById, page.predictions);
        cursor = page.nextCursor;
        more = page.hasMore;
        pagesFetched += 1;
        if (!more || !cursor) break;
      }
      loadedPages.current = pagesFetched;
      setMatches([...matchesById.values()]);
      setPredictions((current) => ({ ...current, ...predictionsById }));
      setNextCursor(cursor);
      setHasMore(more);
    } catch {
      /* Keep the last complete list and retry on the next refresh. */
    } finally {
      loadLock.current = false;
    }
  }, []);
  useEffect(() => setTab(initialTab), [initialTab]);
  useEffect(() => {
    const node = loadSentinel.current;
    if (!node || loadError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "800px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore, loadError]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === "visible") void refreshMatches();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshMatches]);
  useEffect(() => {
    if (!focusMatchId) return;
    const timer = window.setTimeout(
      () =>
        document
          .querySelector(`[data-match-id="${CSS.escape(focusMatchId)}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" }),
      80,
    );
    return () => window.clearTimeout(timer);
  }, [focusMatchId, tab, filtered.length]);
  const changeTab = (next: Tab) => {
    setTab(next);
    const query = new URLSearchParams(window.location.search);
    query.set("tab", next);
    router.replace(`${pathname}?${query.toString()}`, { scroll: false });
  };
  const counts = matches.reduce((result, match) => {
    const state = matchTabFor(match, now);
    if (state) result[state] += 1;
    return result;
  }, { open: 0, live: 0, started: 0 });
  return (
    <main className="matches-arena desktop-predict-page min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32">
      <div className="mx-auto max-w-7xl">
        <div className="matches-arena-breadcrumb"><Link href="/">{t("خانه", "Home")}</Link><span>/</span><span>{t("مسابقات", "Matches")}</span><Link href="/predictions">{t("پیش‌بینی‌های من", "My predictions")}<ArrowLeft size={15} /></Link></div>
        <div className="desktop-page-heading mb-7">
          <p className="text-xs font-black tracking-[.18em] text-brand">
            {t("مسابقه‌ها", "MATCHES")}
          </p>
          <h1 className="mt-2 text-3xl font-black md:text-5xl">
            {t("پیش‌بینی خود را ثبت کنید", "Make your prediction")}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-8 text-[var(--muted)]">
            {t(
              "یک نتیجه برای هر مسابقه ثبت کنید.",
              "Make one prediction for each fixture and compete across every LowBlock leaderboard.",
            )}
          </p>
        </div>
        <div className="matches-arena-summary" aria-label={t("آمار فهرست بارگیری‌شده", "Loaded fixture overview")}>
          <div><i /><span>{t("اتاق مسابقات", "Match centre")}<small>{t("در فهرست بارگیری‌شده", "In the loaded schedule")}</small></span></div>
          {(["open", "live", "started"] as const).map(state => <div key={state}><span>{state === "open" ? t("فرصت پیش‌بینی", "Open for prediction") : state === "live" ? t("در جریان بازی", "In play") : t("مسابقه پایان‌یافته", "Finished matches")}</span><b>{formatNumber(counts[state], language)}</b></div>)}
        </div>
        <section className="matches-arena-status mb-6 rounded-[1.75rem] border border-white/[.08] bg-[#101512] p-3 md:p-4">
          <div className="mb-3 flex items-center justify-between px-1">
            <p className="text-[10px] font-black tracking-[.18em] text-[var(--muted)]">
              {t("وضعیت", "MATCH STATUS")}
            </p>
            <span className="text-xs text-brand">
              {tab === "open"
                ? t("آماده پیش‌بینی", "Prediction open")
                : tab === "live"
                  ? t("در جریان بازی", "On the pitch")
                  : t("نتایج نهایی", "Final scores")}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-2xl border border-white/[.07] bg-black/20 p-1">
            {(["open", "live", "started"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => changeTab(value)}
                className={`relative rounded-xl px-2 py-3 text-center text-sm font-black ${tab === value ? "text-white" : "text-[var(--muted)]"}`}
                aria-pressed={tab === value}
              >
                {tab === value && (
                  <motion.span
                    layoutId="matches-tab"
                    className="absolute inset-0 rounded-xl bg-brand"
                  />
                )}
                <span className="relative z-10">
                  <T
                    fa={
                      value === "open"
                        ? "پیش‌رو"
                        : value === "live"
                          ? "زنده"
                          : "نتایج"
                    }
                    en={
                      value === "open"
                        ? "Upcoming"
                        : value === "live"
                          ? "Live"
                          : "Results"
                    }
                  />
                  <b className="matches-arena-tab-count">{formatNumber(counts[value], language)}</b>
                </span>
              </button>
            ))}
          </div>
        </section>
        <div className="desktop-league-filter mb-8 flex flex-wrap gap-2">
          <motion.button
            type="button"
            aria-label={t("همه مسابقه‌ها", "All matches")}
            aria-pressed={showAllMatches}
            onClick={showAll}
            className={`grid h-12 w-12 place-items-center rounded-lg border ${showAllMatches ? "border-brand bg-brand/15 text-brand" : "border-white/10 bg-white/[.03] text-white/60"}`}
          >
            <Globe2 size={19} />
            <span className="matches-arena-filter-label">{t("همه مسابقه‌ها", "All matches")}</span>
          </motion.button>
          {availableLeagues.map((league, index) => {
            const on = showAllMatches || selected.includes(league.code);
            return (
              <motion.button
                key={league.code}
                type="button"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: index * 0.055 }}
                aria-pressed={on}
                aria-label={league.enName}
                onClick={() => toggleLeague(league.code)}
                className={`relative grid h-12 w-12 place-items-center rounded-lg border ${on ? "border-brand bg-brand/15" : "border-white/10 bg-white/[.03]"}`}
              >
                <img
                  src={league.logo}
                  alt=""
                  className="h-7 w-7 object-contain"
                />
                <span className="matches-arena-filter-label">{t(league.faName, league.enName)}</span>
                {on && (
                  <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-brand">
                    <Check size={11} />
                  </span>
                )}
              </motion.button>
            );
          })}
        </div>
        <div className="matches-arena-list-heading"><div><SlidersHorizontal size={15} /><span>{t("برنامه مسابقات", "Match schedule")}</span><small>{formatNumber(filtered.length, language)} {t("مسابقه در این بخش", "fixtures in this view")}</small></div><span>{t("زمان‌ها بر اساس منطقه زمانی شماست", "Times shown in your local time zone")}</span></div>
        {filtered.length > 0 && <div className="matches-arena-table-head" aria-hidden="true"><span>{t("رقابت", "Competition")}</span><span>{t("مسابقه", "Fixture")}</span><span>{t("زمان شروع", "Kickoff")}</span><span>{t("وضعیت", "Status")}</span><span>{t("پیش‌بینی شما", "Your prediction")}</span><span>{t("ثبت / تحلیل", "Prediction / Analysis")}</span></div>}
        {filtered.length ? (
          <div className="desktop-match-grid grid gap-5 xl:grid-cols-2">
            {filtered.map((match, index) => (
              <motion.div
                key={match.providerMatchId}
                data-match-id={match.providerMatchId}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.045 }}
              >
                <MatchAnalyticsCard
                  match={match}
                  initial={predictions[match.providerMatchId]}
                  index={index}
                  openOnMount={focusMatchId === match.providerMatchId}
                  desktopRow
                  onPredictionSaved={prediction => setPredictions(current => ({ ...current, [match.providerMatchId]: prediction }))}
                />
              </motion.div>
            ))}
          </div>
        ) : hasMore && !loadError ? (
          <div
            className="h-72 animate-pulse rounded-[1.75rem] border border-white/[.08] bg-white/[.04] motion-reduce:animate-none"
            role="status"
          >
            <span className="sr-only">
              {t("در حال بررسی مسابقه‌ها…", "Finding fixtures…")}
            </span>
          </div>
        ) : (
          <MatchEmptyState
            variant={
              loadError
                ? "error"
                : !showAllMatches
                  ? "filtered"
                  : tab === "open"
                    ? "upcoming"
                    : tab === "live"
                      ? "live"
                      : "results"
            }
            onAction={
              loadError
                ? () => void loadMore()
                : !showAllMatches
                  ? showAll
                  : tab !== "open"
                    ? () => changeTab("open")
                    : undefined
            }
            busy={loadingMore}
          />
        )}
        <div
          ref={loadSentinel}
          className="flex min-h-16 items-center justify-center py-5 text-xs text-[var(--muted)]"
          aria-live="polite"
        >
          {loadError && filtered.length > 0 ? (
            <button
              type="button"
              onClick={() => void loadMore()}
              className="rounded-xl border border-white/15 px-4 py-3 text-brand"
            >
              {t(
                "بارگیری بیشتر ناموفق بود؛ تلاش دوباره",
                "Couldn’t load more. Try again",
              )}
            </button>
          ) : loadingMore ? (
            t("در حال بارگیری…", "Loading more matches…")
          ) : hasMore ? (
            t("برای مشاهده بیشتر اسکرول کنید", "Scroll for more matches")
          ) : (
            ""
          )}
        </div>
      </div>
    </main>
  );
}
