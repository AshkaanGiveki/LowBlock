import type { LiveIncident } from "./matchMonitor";

const number = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
};
const person = (p: any): string | undefined => typeof p === "string" ? p : p?.name ?? p?.shortName;

/** End-of-period markers follow every incident in that period's added time. */
export function compareIncidentChronology(a: LiveIncident, b: LiveIncident): number {
  const phase = (event: LiveIncident) => {
    if (event.isPenaltyShootout) return 4;
    if (event.type === "period" && /\b(?:ht|ft|aet)\b|half.?time|full.?time|ended/i.test(event.detail ?? "")) return 3;
    if (event.type === "injury_time") return 1;
    return (event.addedTime ?? 0) > 0 ? 2 : 0;
  };
  return Number(Boolean(a.isPenaltyShootout)) - Number(Boolean(b.isPenaltyShootout)) ||
    (a.time ?? 0) - (b.time ?? 0) || phase(a) - phase(b) ||
    (a.addedTime ?? 0) - (b.addedTime ?? 0);
}

/** Return null for an invalid envelope, [] for an explicitly empty snapshot. */
export function normalizeIncidents(payload: any): LiveIncident[] | null {
  let root = payload;
  for (let i = 0; i < 4 && root && !Array.isArray(root) && !Array.isArray(root.incidents); i++) root = root.data;
  const list = Array.isArray(root) ? root : root?.incidents;
  if (!Array.isArray(list) || list.length > 1000) return null;
  const result: LiveIncident[] = [];
  for (const raw of list) {
    if (!raw || typeof raw.incidentType !== "string") return null;
    if (raw.rescinded === true || raw.isRescinded === true) continue;
    const kind = raw.incidentType.toLowerCase();
    const shootout = Boolean(raw.isPenaltyShootout || /shootout/i.test(kind + " " + (raw.period ?? "") + " " + (raw.incidentClass ?? "")));
    // Coach/bench bookings use sentinel time -5 and carry benchTime.
    // Keep the original sentinel in raw and retain the incident itself.
    const time = number(raw.time) ?? (Number.isInteger(Number(raw.time)) && Number(raw.time) < 0 ? number(raw.benchTime) ?? 0 : null);
    if (time === null) return null;
    const type: LiveIncident["type"] = kind === "goal" ? "goal" : kind.includes("card") ? "card" : kind.includes("substitution") ? "substitution" : kind === "period" ? "period" : kind.startsWith("var") ? "var" : kind.includes("injury") ? "injury_time" : "other";
    const cardClass = String(raw.incidentClass ?? "").toLowerCase();
    const home = number(raw.homeScore), away = number(raw.awayScore);
    result.push({
      id: String(raw.id ?? [raw.incidentType, time, raw.addedTime ?? 0, raw.isHome, raw.player?.id ?? person(raw.player) ?? "", raw.playerIn?.id ?? "", raw.playerOut?.id ?? "", raw.text ?? ""].join(":")),
      type, time, addedTime: (number(raw.addedTime) ?? 0) <= 45 ? number(raw.addedTime) : null, isHome: typeof raw.isHome === "boolean" ? raw.isHome : undefined,
      playerId: number(raw.player?.id) ?? undefined, playerInId: number(raw.playerIn?.id) ?? undefined, playerOutId: number(raw.playerOut?.id) ?? undefined,
      assistId: number(raw.assist1?.id ?? raw.assist?.id) ?? undefined,
      playerName: person(raw.player) ?? person(raw.playerName) ?? person(raw.manager), playerInName: person(raw.playerIn), playerOutName: person(raw.playerOut),
      assistName: person(raw.assist1 ?? raw.assist ?? raw.assists?.[0] ?? raw.assistPlayer),
      cardType: type === "card" ? cardClass === "red" ? "red" : ["yellowred", "secondyellow"].includes(cardClass) ? "yellow_red" : "yellow" : undefined,
      score: home !== null && away !== null ? { home, away } : undefined,
      detail: raw.text ?? raw.incidentClass ?? raw.description, isPenaltyShootout: shootout, raw,
    });
  }
  return [...new Map(result.map(event => [event.id, event])).values()].sort(compareIncidentChronology);
}

/** Stable provider IDs avoid missing icons when abbreviated names differ. */
export function incidentPlayerRole(incident: LiveIncident, player: { id?: number; name?: string; shortName?: string }): "player" | "in" | "out" | "assist" | null {
  for (const [role, id, name] of [
    ["player", incident.playerId ?? (incident.raw as any)?.player?.id, incident.playerName],
    ["in", incident.playerInId ?? (incident.raw as any)?.playerIn?.id, incident.playerInName],
    ["out", incident.playerOutId ?? (incident.raw as any)?.playerOut?.id, incident.playerOutName],
    ["assist", incident.assistId ?? (incident.raw as any)?.assist1?.id, incident.assistName],
  ] as const) {
    if (id != null && player.id != null ? String(id) === String(player.id) : Boolean(name && [player.name, player.shortName].includes(name))) return role;
  }
  return null;
}
