"use client";
import { incidentPlayerRole } from "@/lib/football/sportsapi/incidents";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import clsx from "clsx";
import { TeamCrest } from "./TeamCrest";
import { PlayerPortrait } from "./PlayerPortrait";
import { formationRows } from "@/lib/football/intelligence/presentation";
import { teamName } from "@/lib/football/team-names";
import { formatNumber } from "@/lib/text";
import styles from "./PitchLineup.module.css";

type Player = {
  id: number;
  name: string;
  shortName?: string;
  number?: string | number;
  position?: string;
};

type Side = "home" | "away";
type Language = "fa" | "en";
type Translate = (fa: string, en: string) => string;

type Staff = string | { name?: string; shortName?: string };
type TeamIdentity = {
  id?: number;
  name?: string;
  faName?: string;
  logo?: string | null;
  logoUrl?: string | null;
  teamColors?: { primary?: string; secondary?: string };
  colors?: { primary?: string; secondary?: string };
  managerName?: string;
  coachName?: string;
  manager?: Staff;
  coach?: Staff;
};

type TeamLineup = {
  players?: Player[];
  substitutes?: Player[];
  formation?: string;
  managerName?: string;
  manager?: Staff;
  coach?: Staff;
};

type LineupProps = {
  lineups?: ({ confirmed?: boolean } & Partial<Record<Side, TeamLineup>>) | null;
  match: { homeTeam?: TeamIdentity; awayTeam?: TeamIdentity; provider?: "sportsapi" | "football-api" };
  language: Language;
  t: Translate;
  incidents: any[];
  showSquad?: boolean;
};

function teamColors(team: TeamIdentity | undefined, side: Side): CSSProperties {
  const colors = team?.teamColors ?? team?.colors;
  const valid = (color?: string) => typeof color === "string" && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color);
  return {
    "--kit-color": valid(colors?.primary) ? colors?.primary : side === "home" ? "#1465e5" : "#b72e55",
    "--kit-secondary": valid(colors?.secondary) ? colors?.secondary : side === "home" ? "#1b9cf8" : "#ea577f",
    "--player-card-accent": valid(colors?.primary) ? colors?.primary : side === "home" ? "#1465e5" : "#b72e55",
  } as CSSProperties;
}

function staffName(staff?: Staff) {
  return typeof staff === "string" ? staff.trim() : staff?.name?.trim() || staff?.shortName?.trim();
}

function splitPlayers(players: Player[], counts: number[]) {
  let index = 0;
  return counts.map(count => {
    const row = players.slice(index, index + count);
    index += count;
    // Provider lineups are ordered from the team's natural left-to-right
    // perspective. The pitch is rendered from a fixed camera, so reverse every
    // row to keep the visual placement consistent for both languages and sides.
    return [...row].reverse();
  }).reverse();
}

function playerNumber(number: Player["number"], language: Language) {
  if (typeof number === "number") return formatNumber(number, language);
  if (number && /^\d+$/.test(number) && language === "fa") {
    return number.replace(/\d/g, digit => formatNumber(Number(digit), language));
  }
  return number;
}

const sides: Side[] = ["home", "away"];

export function PitchLineup({ lineups, match, language, t, incidents, showSquad = false }: LineupProps) {
  const [selected, setSelected] = useState<Side>("home");
  const side = lineups?.[selected]?.players?.length ? selected : sides.find(s => lineups?.[s]?.players?.length);
  const lineup = side && lineups?.[side];

  if (!side || !lineup?.players?.length) {
    return (
      <div className={styles.empty}>
        <strong>{t("ترکیب هنوز در دسترس نیست", "Lineups not available yet")}</strong>
        <p>{t("ترکیب واقعی پس از دریافت از ارائه‌دهنده نمایش داده خواهد شد.", "Starting players and formations will appear once received from the provider.")}</p>
      </div>
    );
  }

  const teams = { home: match.homeTeam, away: match.awayTeam };
  const names = {
    home: teamName(language, teams.home?.id ?? 0, teams.home?.name ?? "", match.provider, teams.home?.faName) || t("میزبان", "Home"),
    away: teamName(language, teams.away?.id ?? 0, teams.away?.name ?? "", match.provider, teams.away?.faName) || t("مهمان", "Away"),
  };
  const team = teams[side];
  const crest = team?.logoUrl || team?.logo;
  const manager = lineup.managerName?.trim() || staffName(lineup.manager) || staffName(lineup.coach) || team?.managerName?.trim() || team?.coachName?.trim() || staffName(team?.manager) || staffName(team?.coach);
  const counts = formationRows(lineup.formation, 11);
  const pitchRows = counts && lineup.players.length === 11 && splitPlayers(lineup.players, counts);
  const teamPlayers = [...lineup.players, ...(lineup.substitutes ?? [])];
  const sideIncidents = incidents.filter(incident => incident.isHome === (side === "home") || teamPlayers.some(player => incidentPlayerRole(incident, player) !== null));

  return (
    <div className={clsx(styles.lineup, showSquad && styles.withSquad)} dir={language === "fa" ? "rtl" : "ltr"} lang={language}>
      <section className={styles.board} aria-label={t("ترکیب و چیدمان", "Team lineup and formation")}>
        <div className={styles.switcher} role="group" aria-label={t("انتخاب تیم", "Choose team")}>
          {sides.map(s => (
            <button key={s} type="button" className={styles.teamTab} aria-pressed={side === s}
              onClick={() => setSelected(s)} disabled={!lineups?.[s]?.players?.length} title={names[s]}>
              <span aria-hidden="true"><TeamCrest name={names[s]} logo={teams[s]?.logoUrl || teams[s]?.logo} className={styles.tabCrest} /></span>
              <bdi>{names[s]}</bdi>
            </button>
          ))}
        </div>

        {pitchRows ? (
          <div className={styles.field} data-rows={pitchRows.length} dir="ltr" role="group"
            aria-label={t("چیدمان شماتیک بازیکنان", "Schematic player formation")} style={teamColors(team, side)}>
            <div className={styles.rows}>
              {pitchRows.map((row, i) => (
                <ul key={i} className={styles.row} data-count={row.length}>
                  {row.map((player, j) => (
                    <PitchPlayer key={player.id ?? j} player={player} incidents={sideIncidents} language={language}
                      goalkeeper={i === pitchRows.length - 1} />
                  ))}
                </ul>
              ))}
            </div>
          </div>
        ) : (
          <div className={styles.empty}>
            <strong>{t("چیدمان کامل موجود نیست", "Formation unavailable")}</strong>
            <p>{t("بازیکنان دریافت‌شده در فهرست نمایش داده شده‌اند.", "Received players are shown in the squad list.")}</p>
          </div>
        )}

        <div className={styles.info}>
          <div className={styles.identity}>
            <span aria-hidden="true"><TeamCrest name={names[side]} logo={crest} className={styles.infoCrest} /></span>
            <div className={styles.identityText}>
              <bdi className={styles.teamName} title={names[side]}>{names[side]}</bdi>
              <p className={styles.manager} title={manager}>
                {t("سرمربی", "Manager")}{manager ? <><span aria-hidden="true"> · </span><bdi>{manager}</bdi></> : <span> –</span>}
              </p>
            </div>
          </div>
          <div className={styles.formation}>
            <span className="sr-only">{t("چیدمان تیم", "Formation")}</span>
            <svg viewBox="0 0 24 20" width="22" height="19" fill="currentColor" aria-hidden="true">
              <circle cx="4" cy="14" r="2.3" /><circle cx="12" cy="14" r="2.3" /><circle cx="20" cy="14" r="2.3" />
              <circle cx="7" cy="8" r="1.6" /><circle cx="17" cy="8" r="1.6" /><circle cx="12" cy="5" r="1.6" />
            </svg>
            <strong dir="ltr">{counts ? lineup.formation : "–"}</strong>
          </div>
        </div>
      </section>

      {(showSquad || !pitchRows) ? (
        <aside className={styles.squad}>
          <div className={styles.squadHeading}>
            <h4>{t("بازیکنان اصلی", "Starting players")}</h4>
            {showSquad && <p>{lineups?.confirmed === true ? t("ترکیب تأیید شده", "Confirmed lineup") : t("ترکیب تأیید نشده", "Lineup not confirmed")}</p>}
          </div>
          <SquadList players={lineup.players} />
          {!!lineup.substitutes?.length && <>
            <h4 className={styles.reserveHeading}>{t("بازیکنان ذخیره", "Substitutes")}</h4>
            <SquadList players={lineup.substitutes} incidents={sideIncidents} />
          </>}
        </aside>
      ) : !!lineup.substitutes?.length && (
        <aside className={styles.squad}>
          <h4>{t("بازیکنان ذخیره", "Substitutes")}</h4>
          <SquadList players={lineup.substitutes} incidents={sideIncidents} compact />
        </aside>
      )}
    </div>
  );
}

function SquadList({ players, incidents = [], compact = false }: { players: Player[]; incidents?: any[]; compact?: boolean }) {
  return (
    <ul className={clsx(styles.squadList, compact && styles.compactList)}>
      {players.map((player, i) => (
        <li key={player.id ?? i}>
          <span className={styles.squadPortrait}>
            <PlayerPortrait id={player.id} name={player.name} number={player.number} className="h-8 w-8" />
            <span className={styles.reserveBadges}>
              {incidents.filter(incident => incidentMatchesPlayer(incident, player)).map((incident, index) => (
                <IncidentIcon key={incident.id ?? index} kind={getIncidentKind(incident)}
                  direction={incidentPlayerRole(incident, player) === "in" ? "in" : "out"} />
              ))}
            </span>
          </span>
          <bdi className={compact ? styles.squadName : undefined} title={player.name}>{compact ? compactPlayerName(player.shortName || player.name) : player.name}</bdi>
          {!compact && player.position && <span className={styles.position}>{player.position}</span>}
        </li>
      ))}
    </ul>
  );
}

function compactPlayerName(value: string) {
  const name = value.trim();
  const lastPeriod = name.lastIndexOf(".");
  return lastPeriod >= 0 ? name.slice(lastPeriod + 1).trim() || name : name;
}

type IncidentKind = "goal" | "assist" | "card" | "own_goal" | "penalty_miss" | "substitution" | "var" | "injury" | "other";

function getIncidentKind(incident: any): IncidentKind {
  const text = `${incident?.type || ""} ${incident?.detail || ""} ${incident?.incidentClass || ""}`.toLowerCase();
  if (text.includes("own") && text.includes("goal")) return "own_goal";
  if ((text.includes("penalty") || text.includes("pen")) && (text.includes("miss") || text.includes("fail"))) return "penalty_miss";
  if (text.includes("assist")) return "assist";
  if (text.includes("card")) return "card";
  if (text.includes("substitution") || text.includes("sub")) return "substitution";
  if (text.includes("var")) return "var";
  if (text.includes("injury")) return "injury";
  if (text.includes("goal")) return "goal";
  return "other";
}

/**
 * Compact event glyphs sourced from Aria Icons (icons.leularia.com):
 * atlas-icons:football-soccer-ball and tabler:arrows-exchange. They are kept
 * inline so the lineup never depends on a runtime icon request.
 */
function IncidentIcon({ kind, direction }: { kind: IncidentKind; direction?: "in" | "out" }) {
  const color = kind === "goal" ? "#b7ff4d" : kind === "assist" ? "#7dd3fc" : kind === "card" ? "#fbbf24" : kind === "own_goal" ? "#fcd34d" : kind === "penalty_miss" ? "#fda4af" : kind === "substitution" ? direction === "out" ? "#fb7185" : "#6ee7b7" : kind === "var" ? "#93c5fd" : "#d1d5db";
  const label = kind.replace("_", " ");
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={label}>
      <title>{label}</title>
      {kind === "goal" && <path fill={color} stroke="none" d="M12 22C6.475 22 2 17.525 2 11.975C2 6.475 6.475 2 12 2C17.525 2 22 6.475 22 11.975C22 17.525 17.525 22 12 22ZM9.625 18.375L12 16.725L14.375 18.375C15.5 17.95 16.5 17.225 17.275 16.25L16.375 13.45L18.775 11.675C18.7 10.4 18.325 9.275 17.65 8.25H14.775L13.825 5.425C13.225 5.25 12.625 5.175 12 5.175C11.375 5.175 10.775 5.25 10.175 5.425L9.225 8.25H6.35C5.675 9.275 5.3 10.4 5.225 11.675L7.625 13.45L6.725 16.25C7.5 17.225 8.5 17.95 9.625 18.375ZM12 15.35L8.85 13.075L10.025 9.35H13.975L15.15 13.075L12 15.35Z" />}
      {kind === "assist" && <path fill="none" stroke={color} strokeWidth="1.5" d="M12.61 8.94l2.11 1.54q.61.44.38 1.15l-.81 2.49q-.23.71-.98.71h-2.62q-.75 0-.98-.71l-.81-2.49q-.23-.71.38-1.15l2.11-1.54q.61-.44 1.22 0M12 6.75V4.5m4.99 5.88l2.14-.7m-4.04 6.57l1.32 1.82m-7.5-1.82l-1.32 1.82m-.58-7.69l-2.14-.7" />}
      {kind === "card" && <rect x="7" y="4" width="10" height="16" rx="1" />}
      {kind === "own_goal" && <><path d="M5 6h14M7 6v12h10V6M9 18l3-4 3 4" /><path d="M12 3v7M9.5 7.5 12 10l2.5-2.5" /></>}
      {kind === "penalty_miss" && <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="m7 7 10 10M17 7 7 17" /></>}
      {kind === "substitution" && <><path d="M4.5 16.5 7.5 19.5 10.5 16.5M7.5 19.5V4.5M19.5 7.5 16.5 4.5 13.5 7.5M16.5 4.5V19.5" /></>}
      {kind === "var" && <><rect x="4" y="5" width="16" height="13" rx="2" /><path d="M8 21h8M12 18v3M8 9h8M8 12h5" /></>}
      {kind === "injury" && <><path d="M7 5h10v14H7z" /><path d="M10 9h4M12 7v4M9 15h6" /></>}
      {kind === "other" && <><path d="m12 3 8 9-8 9-8-9z" /><circle cx="12" cy="12" r="1" /></>}
    </svg>
  );
}

function matchesName(name: unknown, player: Player) {
  return Boolean(name && (name === player.name || name === player.shortName));
}

function incidentMatchesPlayer(incident: any, player: Player) {
  return incidentPlayerRole(incident, player) !== null;
}

function AdaptivePlayerName({ name }: { name: string }) {
  const ref = useRef<HTMLElement>(null);
  const [fitted, setFitted] = useState<{ text: string; size: number } | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return;
    let active = true;
    const fit = () => {
      if (!active || !element.clientWidth) return;
      const css = getComputedStyle(element);
      const available = element.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - 1;
      const max = Math.max(7, Math.min(10.5, element.closest('[data-rows]')!.clientWidth * .028));
      const fits = (text: string, size: number) => {
        context.font = `${css.fontWeight} ${size}px ${css.fontFamily}`;
        return context.measureText(text).width <= available;
      };
      let size = max;
      while (size > 7 && !fits(name, size)) size = Math.max(7, size - .5);
      let text = name;
      if (!fits(text, size)) {
        const words = name.trim().split(/\s+/);
        const candidates = [compactPlayerName(name), words.at(-1) || name];
        text = candidates.find(candidate => fits(candidate, size)) ?? (words.at(-1) || name);
        if (!fits(text, size)) {
          const letters = Array.from(text);
          while (letters.length && !fits(letters.join("") + "…", size)) letters.pop();
          text = letters.join("") + "…";
        }
      }
      setFitted(previous => previous?.text === text && previous.size === size ? previous : { text, size });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    void document.fonts.ready.then(fit);
    return () => { active = false; observer.disconnect(); };
  }, [name]);

  return <bdi ref={ref} className={styles.playerName} style={fitted ? { "--player-name-size": `${fitted.size}px` } as CSSProperties : undefined} title={name} aria-label={name}>{fitted?.text ?? name}</bdi>;
}

function PitchPlayer({ player, incidents, goalkeeper, language }: { player: Player; incidents: any[]; goalkeeper: boolean; language: Language }) {
  const relevant = incidents.filter(incident => incidentMatchesPlayer(incident, player));
  const cards = relevant.filter(incident => incident.type === "card");
  const kinds = new Set<IncidentKind>();
  let substitution: "in" | "out" | undefined;
  for (const incident of relevant) {
    if (incidentPlayerRole(incident, player) === "assist") kinds.add("assist");
    if (incidentPlayerRole(incident, player) === "in") substitution = "in";
    if (incidentPlayerRole(incident, player) === "out") substitution = "out";
    if (incidentPlayerRole(incident, player) === "player" && incident.type !== "card") kinds.add(getIncidentKind(incident));
  }
  if (substitution) kinds.add("substitution");
  const badges = [...kinds].slice(0, 3);
  const number = playerNumber(player.number, language);

  return (
    <li className={clsx(styles.player, goalkeeper && styles.goalkeeper)} title={player.name}>
      <div className={styles.card} data-testid="lineup-player-card">
        <div className={styles.frame}>
          <div className={styles.picture}>
            <PlayerPortrait id={player.id} name={player.shortName || player.name} variant="pitch" />
            <span className={styles.accentGlow} aria-hidden="true" />
          </div>
          <div className={styles.meta}>
            {number != null && number !== "" && <bdi className={styles.number} aria-label={`${player.name} ${number}`}>{number}</bdi>}
            <AdaptivePlayerName name={player.shortName || player.name} />
          </div>
        </div>
      </div>
      {badges.length > 0 && <span className={styles.badges}>{badges.map(kind => (
        <IncidentIcon key={kind} kind={kind} direction={substitution} />
      ))}</span>}
      {cards.length > 0 && <span className={clsx(styles.badges, styles.cards)}>
        {cards.map((card, i) => <span key={card.id ?? i} className={styles.booking} title={card.cardType || "card"} data-color={card.cardType} />)}
      </span>}
    </li>
  );
}
