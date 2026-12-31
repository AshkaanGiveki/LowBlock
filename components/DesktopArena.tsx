"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { skipToken, useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  LockKeyhole,
  Shield,
} from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { UserAvatar } from "@/components/UserAvatar";
import { TeamCrest } from "@/components/TeamCrest";
import { LocalDate, LocalTime } from "@/components/LocalDateTime";
import { MatchEmptyState } from "@/components/MatchEmptyState";
import { useToast } from "@/components/ToastProvider";
import { teamName } from "@/lib/football/team-names";
import { formatNumber } from "@/lib/text";
import { getLeague, FEATURED_COMPETITION_CODES } from "@/lib/football/leagues";
import { trackAnalyticsEvent } from "@/lib/analytics/events";
import type { DesktopHomeDashboard } from "@/components/DesktopHomeDashboard";
import type { MatchRecord } from "@/lib/football/data";

type Props = React.ComponentProps<typeof DesktopHomeDashboard>;
type Prediction = { homeGoals: number; awayGoals: number };

export function DesktopArena(props: Props) {
  const {
    matches,
    rows,
    username,
    rank,
    points,
    exact,
    clubName,
    fixtureContent,
    allPredicted,
  } = props;
  const { language, t } = useLanguage();
  // Observe the existing navigation cache; this view issues no additional request.
  const { data: navigation } = useQuery<{
    club?: { club?: { imageUrl?: string | null } };
  }>({ queryKey: ["navigation-context"], queryFn: skipToken, enabled: false });
  const clubImage = navigation?.club?.club?.imageUrl;
  const [selectedId, setSelectedId] = useState<string>();
  const [league, setLeague] = useState("");
  const [saved, setSaved] = useState<Record<string, Prediction>>({});
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);
  const predictions = { ...props.predictions, ...saved };
  const match =
    matches.find((m) => m.providerMatchId === selectedId) ??
    matches.find((m) => !props.predictions[m.providerMatchId]) ??
    matches[0];
  const filtered = matches.filter((m) => !league || m.leagueCode === league);
  const number = (value: number | string) =>
    typeof value === "number" ? formatNumber(value, language) : value;
  const name = (team: MatchRecord["homeTeam"]) =>
    teamName(language, team.id, team.name, undefined, team.faName);
  const competition = match ? getLeague(match.leagueCode) : null;
  const locale = language === "fa" ? "fa-IR" : "en-GB";
  const topRows = rows.slice(0, 3);
  const me = rows.find((row) => row.username === username);
  const ranking = [...topRows, ...(me && !topRows.includes(me) ? [me] : [])];
  return (
    <section
      className="arena-home"
      aria-label={t("اتاق رقابت لووبلاک", "LowBlock competition arena")}
    >
      <div
        className="arena-performance"
        aria-label={t("عملکرد هفتگی", "Weekly performance")}
      >
        <div className="arena-week">
          <i />
          {t("هفته جاری", "This week")}
        </div>
        <div>
          <span>{t("رتبه این هفته", "Weekly rank")}</span>
          <b>{number(rank)}</b>
        </div>
        <div>
          <span>{t("امتیاز هفته", "Weekly points")}</span>
          <b>{number(points)}</b>
        </div>
        <div>
          <span>{t("پیش‌بینی دقیق", "Exact predictions")}</span>
          <b>{number(exact)}</b>
        </div>
      </div>
      <div className="arena-stage">
        <div className="arena-pitch" aria-hidden="true">
          <i />
          <span />
        </div>
        <div className="arena-stage-copy">
          <h1>
            {t("بازی بعدی،", "Next match,")}
            <br />
            {t("تصمیم شما.", "your call.")}
          </h1>
          {competition && (
            <div className="arena-competition">
              <img className="league-logo" src={competition.logo} alt="" />
              <span>{t(competition.faName, competition.enName)}</span>
            </div>
          )}
          {match && (
            <div className="arena-kickoff">
              <CalendarDays size={18} />
              <LocalDate value={match.kickoffAt} locale={locale} />
              <LocalTime value={match.kickoffAt} locale={locale} />
            </div>
          )}
        </div>
        <div className="arena-prediction-stage">
          {fixtureContent ? (
            <div className="arena-feed-state">{fixtureContent}</div>
          ) : match ? (
            <ArenaPrediction
              key={match.providerMatchId}
              match={match}
              now={now}
              initial={predictions[match.providerMatchId]}
              onSaved={(prediction) =>
                setSaved((previous) => ({
                  ...previous,
                  [match.providerMatchId]: prediction,
                }))
              }
            />
          ) : (
            <MatchEmptyState
              variant={allPredicted ? "complete" : "upcoming"}
              compact
            />
          )}
        </div>
        <nav
          className="arena-fixture-picker"
          aria-label={t("انتخاب مسابقه", "Choose match")}
        >
          {matches.slice(0, 3).map((m) => (
            <button
              type="button"
              key={m.providerMatchId}
              aria-pressed={m.providerMatchId === match?.providerMatchId}
              onClick={() => setSelectedId(m.providerMatchId)}
            >
              <span className="arena-picker-teams">
                <span>
                  <TeamCrest
                    name={name(m.homeTeam)}
                    logo={m.homeTeam.logoUrl}
                  />
                  {name(m.homeTeam)}
                </span>
                <span>
                  <TeamCrest
                    name={name(m.awayTeam)}
                    logo={m.awayTeam.logoUrl}
                  />
                  {name(m.awayTeam)}
                </span>
              </span>
              <span className="arena-picker-time">
                <LocalDate value={m.kickoffAt} locale={locale} />
                <LocalTime value={m.kickoffAt} locale={locale} />
              </span>
            </button>
          ))}
        </nav>
      </div>
      <div className="arena-lower">
        <section
          className="arena-schedule"
          aria-label={t("مسابقه‌های پیش‌رو", "Upcoming fixtures")}
        >
          <nav
            className="arena-tabs"
            aria-label={t("وضعیت مسابقه‌ها", "Fixture views")}
          >
            <span aria-current="page">{t("آینده", "Upcoming")}</span>
            <Link href="/predictions">
              {t("پیش‌بینی‌های من", "My predictions")}
            </Link>
            <Link href="/matches?tab=results">
              {t("پایان‌یافته", "Finished")}
            </Link>
          </nav>
          <div
            className="arena-filters"
            role="group"
            aria-label={t("فیلتر لیگ", "Filter league")}
          >
            <button aria-pressed={!league} onClick={() => setLeague("")}>
              {t("همه مسابقات", "All matches")}
            </button>
            {FEATURED_COMPETITION_CODES.filter((code) => code !== "FR1").map(
              (code) => {
                const item = getLeague(code);
                return (
                  item && (
                    <button
                      aria-pressed={league === code}
                      key={code}
                      onClick={() => setLeague(code)}
                    >
                      <img className="league-logo" src={item.logo} alt="" />
                      {t(item.faName, item.enName)}
                    </button>
                  )
                );
              },
            )}
          </div>
          <table className="arena-table">
            <thead>
              <tr>
                <th scope="col">{t("مسابقه", "Match")}</th>
                <th scope="col">{t("زمان شروع", "Kickoff")}</th>
                <th scope="col">{t("وضعیت", "Status")}</th>
                <th scope="col">{t("پیش‌بینی شما", "Your prediction")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => {
                const prediction = predictions[m.providerMatchId];
                const finished = ["FINISHED", "FT", "AET"].includes(m.status);
                const locked =
                  now !== null &&
                  (new Date(m.kickoffAt).getTime() <= now ||
                    !["SCHEDULED", "NS", "TIMED"].includes(m.status));
                return (
                  <tr
                    key={m.providerMatchId}
                    className={
                      selectedId === m.providerMatchId
                        ? "arena-selected-row"
                        : ""
                    }
                  >
                    <td>
                      <button
                        className="arena-table-match"
                        onClick={() => setSelectedId(m.providerMatchId)}
                      >
                        <span>
                          <TeamCrest
                            name={name(m.homeTeam)}
                            logo={m.homeTeam.logoUrl}
                          />
                          {name(m.homeTeam)}
                        </span>
                        <i>–</i>
                        <span>
                          <TeamCrest
                            name={name(m.awayTeam)}
                            logo={m.awayTeam.logoUrl}
                          />
                          {name(m.awayTeam)}
                        </span>
                      </button>
                    </td>
                    <td>
                      <LocalDate value={m.kickoffAt} locale={locale} />
                      <LocalTime value={m.kickoffAt} locale={locale} />
                    </td>
                    <td>
                      <span
                        className={`arena-status ${prediction && !locked ? "arena-saved" : ""} ${locked ? "arena-locked" : ""}`}
                      >
                        {finished ? (
                          t("پایان‌یافته", "Finished")
                        ) : locked ? (
                          <>
                            {t("قفل شده", "Locked")}
                            <LockKeyhole size={14} />
                          </>
                        ) : prediction ? (
                          <>
                            {t("ثبت شده", "Saved")}
                            <Check size={16} />
                          </>
                        ) : (
                          t("آماده پیش‌بینی", "Open for prediction")
                        )}
                      </span>
                    </td>
                    <td className="arena-table-score">
                      {prediction ? (
                        <span dir="ltr">
                          {number(prediction.homeGoals)} –{" "}
                          {number(prediction.awayGoals)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!filtered.length && (
            <div className="arena-empty">
              {fixtureContent
                ? t("در حال بارگیری مسابقه‌ها…", "Loading fixtures…")
                : t(
                    "در این بخش مسابقه‌ای موجود نیست.",
                    "No fixtures available in this view.",
                  )}
              <Link href="/matches">
                {t("مشاهده همه مسابقات", "View all matches")}
                <ChevronLeft size={14} />
              </Link>
            </div>
          )}
        </section>
        <aside className="arena-context">
          <section className="arena-ranking">
            <div className="arena-section-title">
              <h2>{t("رده‌بندی جهانی", "Global ranking")}</h2>
              <Link
                href="/lowblock"
                aria-label={t("مشاهده رده‌بندی", "View ranking")}
              >
                <ChevronLeft size={18} />
              </Link>
            </div>
            <table>
              <thead>
                <tr>
                  <th>{t("رتبه", "Rank")}</th>
                  <th>{t("کاربر", "Player")}</th>
                  <th>{t("امتیاز", "Points")}</th>
                </tr>
              </thead>
              <tbody>
                {ranking.map((row, i) => (
                  <tr
                    key={row.userId}
                    className={
                      row.username === username ? "arena-current-player" : ""
                    }
                  >
                    <td>{number(row.rank ?? i + 1)}</td>
                    <td>
                      <Link href={`/u/${encodeURIComponent(row.username)}`}>
                        <UserAvatar
                          name={row.username}
                          avatarUrl={row.avatarUrl}
                          className="h-7 w-7 text-[10px]"
                        />
                        <span dir="auto">{row.username}</span>
                      </Link>
                    </td>
                    <td>{number(row.points)}</td>
                  </tr>
                ))}
                {username && !me && (
                  <tr className="arena-current-player">
                    <td>{number(rank)}</td>
                    <td>
                      <span dir="auto">{username}</span>
                    </td>
                    <td>{number(points)}</td>
                  </tr>
                )}
              </tbody>
            </table>
            {!ranking.length && !username && (
              <div className="arena-empty">
                <Link href="/login">
                  {t(
                    "برای دیدن رتبه‌بندی وارد شوید",
                    "Sign in to see your ranking",
                  )}
                  <ChevronLeft size={14} />
                </Link>
              </div>
            )}
          </section>
          <section className="arena-club">
            <div className="arena-section-title">
              <h2>{t("باشگاه من", "My club")}</h2>
              <Link href="/club" aria-label={t("مشاهده باشگاه", "View club")}>
                <ChevronLeft size={18} />
              </Link>
            </div>
            <div className="arena-club-content">
              {clubImage ? (
                <img src={clubImage} alt="" className="arena-club-image" />
              ) : (
                <Shield size={56} strokeWidth={1.25} />
              )}
              <div>
                <b>{clubName ?? t("باشگاهت را بساز", "Build your club")}</b>
                <small>{t("باشگاه پیش‌بینی", "Prediction club")}</small>
              </div>
              <Link href={clubName ? "/club" : "/club/create"}>
                {clubName
                  ? t("مشاهده باشگاه", "View club")
                  : t("ساخت باشگاه", "Create club")}
                <ChevronLeft size={12} />
              </Link>
            </div>
          </section>
        </aside>
      </div>
    </section>
  );
}

function ArenaPrediction({
  match,
  now,
  initial,
  onSaved,
}: {
  match: MatchRecord;
  now: number | null;
  initial?: Prediction;
  onSaved: (prediction: Prediction) => void;
}) {
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const [home, setHome] = useState(initial?.homeGoals.toString() ?? "0");
  const [away, setAway] = useState(initial?.awayGoals.toString() ?? "0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [authRequired, setAuthRequired] = useState(false);
  const kickoff = new Date(match.kickoffAt).getTime();
  const locked =
    now === null ||
    now >= kickoff ||
    !["SCHEDULED", "NS", "TIMED"].includes(match.status);
  const remaining = Math.max(
    0,
    Math.floor((kickoff - (now ?? kickoff)) / 1000),
  );
  const timer = [
    Math.floor(remaining / 3600),
    Math.floor(remaining / 60) % 60,
    remaining % 60,
  ]
    .map((n) =>
      formatNumber(n, language, {
        minimumIntegerDigits: 2,
        useGrouping: false,
      }),
    )
    .join(" : ");
  const saved =
    initial &&
    Number(home) === initial.homeGoals &&
    Number(away) === initial.awayGoals &&
    home !== "" &&
    away !== "";
  const team = (side: "home" | "away") => {
    const item = side === "home" ? match.homeTeam : match.awayTeam;
    const name = teamName(language, item.id, item.name, undefined, item.faName);
    return (
      <div className="arena-hero-team">
        <TeamCrest name={name} logo={item.logoUrl} />
        <b>{name}</b>
      </div>
    );
  };
  const score = (side: "home" | "away") => {
    const value = side === "home" ? home : away;
    const setter = side === "home" ? setHome : setAway;
    const label = side === "home" ? t("میزبان", "Home") : t("میهمان", "Away");
    return (
      <label className="arena-score-control">
        <span>{label}</span>
        <div>
          <input
            aria-label={label}
            type="text"
            inputMode="numeric"
            pattern="[0-9۰-۹٠-٩]*"
            maxLength={2}
            value={
              value === ""
                ? ""
                : formatNumber(Number(value), language, { useGrouping: false })
            }
            placeholder="–"
            disabled={locked || busy}
            onChange={(event) => {
              const normalized = event.target.value
                .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
                .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
              if (/^\d{0,2}$/.test(normalized) && Number(normalized) <= 30)
                setter(normalized);
            }}
          />
          <span className="arena-score-steppers">
            <button
              type="button"
              tabIndex={-1}
              disabled={locked || busy || Number(value) >= 30}
              aria-label={`${label} +1`}
              onClick={() => setter(String(Math.min(30, Number(value) + 1)))}
            >
              <ChevronUp size={15} />
            </button>
            <button
              type="button"
              tabIndex={-1}
              disabled={locked || busy || value === "" || Number(value) <= 0}
              aria-label={`${label} -1`}
              onClick={() => setter(String(Math.max(0, Number(value) - 1)))}
            >
              <ChevronDown size={15} />
            </button>
          </span>
        </div>
      </label>
    );
  };
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked || busy || home === "" || away === "") return;
    setBusy(true);
    setError("");
    setAuthRequired(false);
    try {
      const response = await fetch("/api/predictions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          matchId: match.providerMatchId,
          homeGoals: Number(home),
          awayGoals: Number(away),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401 || data.error === "AUTH_REQUIRED") {
        setAuthRequired(true);
        return;
      }
      if (!response.ok)
        throw new Error(
          response.status === 409
            ? t(
                "زمان پیش‌بینی این مسابقه به پایان رسیده است.",
                "Predictions for this match are now locked.",
              )
            : t(
                "ثبت پیش‌بینی انجام نشد. دوباره تلاش کنید.",
                "Could not save prediction. Please retry.",
              ),
        );
      trackAnalyticsEvent("prediction_submitted", {
        match_id: String(match.publicMatchId ?? match.providerMatchId),
        competition: match.leagueCode,
        language,
        prediction_mode: "registered",
      });
      if (data.created === true)
        trackAnalyticsEvent("first_prediction", {
          match_id: String(match.publicMatchId ?? match.providerMatchId),
          competition: match.leagueCode,
          language,
          prediction_mode: "registered",
        });
      onSaved({ homeGoals: Number(home), awayGoals: Number(away) });
      showToast(t("پیش‌بینی ذخیره شد.", "Prediction saved."), "success");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : t("خطا در اتصال", "Connection error"),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="arena-prediction" onSubmit={submit}>
      <div className="arena-countdown">
        <span>
          {locked
            ? t("پیش‌بینی بسته است", "Predictions closed")
            : t("شروع بازی در", "Kickoff in")}
        </span>
        <b
          dir="ltr"
          aria-label={t("زمان باقی‌مانده تا شروع", "Time until kickoff")}
        >
          {locked ? "— : — : —" : timer}
        </b>
      </div>
      <div className="arena-scoreboard">
        {team("home")}
        {score("home")}
        <i>–</i>
        {score("away")}
        {team("away")}
      </div>
      <button
        className="arena-submit"
        type="submit"
        disabled={
          locked || busy || home === "" || away === "" || Boolean(saved)
        }
      >
        {locked ? (
          <>
            <LockKeyhole size={18} />
            {t("پیش‌بینی قفل شده", "Prediction locked")}
          </>
        ) : busy ? (
          t("در حال ثبت…", "Saving…")
        ) : saved ? (
          <>
            <Check size={18} />
            {t("ثبت شده", "Saved")}
          </>
        ) : (
          t("ثبت پیش‌بینی", "Submit prediction")
        )}
      </button>
      <div className="arena-form-feedback" aria-live="polite">
        {authRequired ? (
          <Link href="/login">
            {t(
              "برای ثبت پیش‌بینی وارد حساب شوید ←",
              "Sign in to submit your prediction →",
            )}
          </Link>
        ) : (
          error
        )}
      </div>
    </form>
  );
}
