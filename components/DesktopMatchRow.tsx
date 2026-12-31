"use client";

import { BarChart3, Check, LockKeyhole } from "lucide-react";
import { useSyncExternalStore } from "react";
import { TeamCrest } from "@/components/TeamCrest";
import { LocalDate, LocalTime } from "@/components/LocalDateTime";
import { getLeague } from "@/lib/football/leagues";
import { formatNumber } from "@/lib/text";
import type { PredictionCard } from "@/components/PredictionCard";

type Match = React.ComponentProps<typeof PredictionCard>["match"];
const desktopQuery = "(min-width: 1200px)";
function subscribeDesktop(listener: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
const isDesktop = () => window.matchMedia(desktopQuery).matches;
const serverDesktop = () => false;
type Props = {
  match: Match;
  homeName: string;
  awayName: string;
  home: string;
  away: string;
  setHome: (value: string) => void;
  setAway: (value: string) => void;
  busy: boolean;
  saved: boolean;
  hasPrediction: boolean;
  locked: boolean;
  live: boolean;
  error: string;
  language: "fa" | "en";
  onSubmit: () => void;
  onDetails: () => void;
  focusOnMount?: boolean;
};

/** Desktop presentation of PredictionCard's existing state and handlers; no requests. */
export function DesktopMatchRow(props: Props) {
  const desktop = useSyncExternalStore(
    subscribeDesktop,
    isDesktop,
    serverDesktop,
  );
  // Avoid mounting duplicate images and score controls on mobile.
  if (!desktop) return <div className="matches-arena-row" aria-hidden="true" />;
  const {
    match,
    homeName,
    awayName,
    home,
    away,
    setHome,
    setAway,
    busy,
    saved,
    hasPrediction,
    locked,
    live,
    error,
    language,
    onSubmit,
    onDetails,
  } = props;
  const t = (fa: string, en: string) => (language === "fa" ? fa : en);
  const number = (value: number) =>
    formatNumber(value, language, { useGrouping: false });
  const league = match.leagueCode ? getLeague(match.leagueCode) : undefined;
  const final = ["FINISHED", "FT", "AET", "AP"].includes(match.status);
  const showResult =
    (final || live) && match.homeGoals != null && match.awayGoals != null;
  const locale = language === "fa" ? "fa-IR" : "en-GB";
  function score(side: "home" | "away") {
    const value = side === "home" ? home : away;
    const change = side === "home" ? setHome : setAway;
    const label =
      side === "home"
        ? t(`پیش‌بینی میزبان ${homeName}`, `Home prediction ${homeName}`)
        : t(`پیش‌بینی میهمان ${awayName}`, `Away prediction ${awayName}`);
    return (
      <input
        type="text"
        inputMode="numeric"
        maxLength={2}
        placeholder="–"
        value={value === "" ? "" : number(Number(value))}
        aria-label={label}
      autoFocus={props.focusOnMount && side === "home"}
        disabled={busy}
        onChange={(event) => {
          const normalized = event.target.value.replace(/[۰-۹٠-٩]/g, (digit) =>
            String(digit.charCodeAt(0) & 15),
          );
          if (
            /^\d{0,2}$/.test(normalized) &&
            (normalized === "" || Number(normalized) <= 30)
          )
            change(normalized);
        }}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            home !== "" &&
            away !== "" &&
            !busy &&
            !saved
          )
            onSubmit();
        }}
      />
    );
  }
  return (
    <article
      className={`matches-arena-row ${saved ? "is-predicted" : ""} ${locked ? "is-locked" : ""}`}
      aria-label={`${homeName} – ${awayName}`}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        className="matches-arena-competition"
        title={league ? t(league.faName, league.enName) : match.leagueCode}
      >
        {league && (
          <img
            src={league.logo}
            alt={t(league.faName, league.enName)}
            className="league-logo"
          />
        )}
        <span>{league?.short ?? match.leagueCode}</span>
      </div>
      <div className="matches-arena-duel">
        <span>
          <TeamCrest name={homeName} logo={match.homeTeam.logoUrl} />
          <b>{homeName}</b>
        </span>
        <span className="matches-arena-result">
          {showResult ? (
            <>
              <bdi dir={language === "fa" ? "rtl" : "ltr"}>
                <span>{number(match.homeGoals!)}</span>
                <i>–</i>
                <span>{number(match.awayGoals!)}</span>
              </bdi>
              {match.homePenaltyGoals != null &&
                match.awayPenaltyGoals != null && (
                  <small dir={language === "fa" ? "rtl" : "ltr"}>
                    {t("پنالتی", "PEN")} {number(match.homePenaltyGoals)} –{" "}
                    {number(match.awayPenaltyGoals)}
                  </small>
                )}
            </>
          ) : (
            <i>–</i>
          )}
        </span>
        <span>
          <TeamCrest name={awayName} logo={match.awayTeam.logoUrl} />
          <b>{awayName}</b>
        </span>
      </div>
      <div className="matches-arena-time">
        <LocalTime value={match.kickoffAt} locale={locale} />
        <LocalDate value={match.kickoffAt} locale={locale} />
      </div>
      <div className="matches-arena-state">
        <span
          className={
            final
              ? "is-final"
              : locked
                ? "is-live"
                : saved
                  ? "is-saved"
                  : "is-open"
          }
        >
          {final ? (
            t("پایان‌یافته", "Finished")
          ) : locked ? (
            <>
              <i />
              {t("در جریان", "In play")}
              {live && match.elapsed != null && (
                <small dir="ltr">{number(match.elapsed)}′</small>
              )}
            </>
          ) : saved ? (
            <>
              <Check size={14} />
              {t("ثبت شده", "Saved")}
            </>
          ) : (
            t("آماده پیش‌بینی", "Open for prediction")
          )}
        </span>
      </div>
      <div className="matches-arena-pick">
        {locked ? (
          hasPrediction ? (
            <bdi dir={language === "fa" ? "rtl" : "ltr"}>
              <span>{number(Number(home))}</span>
              <i>–</i>
              <span>{number(Number(away))}</span>
            </bdi>
          ) : (
            <span className="matches-arena-no-pick">
              <LockKeyhole size={12} />
              {t("ثبت نشده", "No prediction")}
            </span>
          )
        ) : (
          <div>
            {score("home")}
            <i>:</i>
            {score("away")}
          </div>
        )}
      </div>
      <div className="matches-arena-actions">
        {!locked && (
          <button
            className="matches-arena-submit"
            type="button"
            onClick={onSubmit}
            disabled={busy || saved || home === "" || away === ""}
          >
            {busy ? (
              t("در حال ثبت…", "Saving…")
            ) : saved ? (
              <>
                <Check size={14} />
                {t("ثبت شده", "Saved")}
              </>
            ) : (
              t("ثبت پیش‌بینی", "Predict")
            )}
          </button>
        )}
        <button
          type="button"
          onClick={onDetails}
          className="matches-arena-details"
          aria-label={t(
            `تحلیل مسابقه ${homeName} و ${awayName}`,
            `Match analysis ${homeName} vs ${awayName}`,
          )}
          title={t("تحلیل مسابقه", "Match analysis")}
        >
          <BarChart3 size={17} />
          {locked && <span>{t("تحلیل مسابقه", "Match analysis")}</span>}
        </button>
      </div>
      {error && (
        <p role="alert" className="matches-arena-error">
          {error}
        </p>
      )}
    </article>
  );
}
