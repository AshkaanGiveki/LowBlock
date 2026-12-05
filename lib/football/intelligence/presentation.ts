import { validMatchMinute } from "../sportsapi/minute";

/** Pure presentation helpers. Missing values never become zero. */
export function numericStat(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== "string" || !/^\d+(?:\.\d+)?%?$/.test(value.trim())) return null;
  return Number(value.trim().replace("%", ""));
}
export function comparisonShares(home: unknown, away: unknown): [number, number] | null {
  const a = numericStat(home), b = numericStat(away);
  if (a === null || b === null || a + b === 0) return null;
  return [a / (a + b) * 100, b / (a + b) * 100];
}
export function formationRows(formation: unknown, count: number): number[] | null {
  if (typeof formation !== "string" || !/^\d(?:-\d){2,4}$/.test(formation)) return null;
  const rows = formation.split("-").map(Number);
  if (rows.some(n => n < 1 || n > 5) || rows.reduce((sum, n) => sum + n, 0) !== 10 || count !== 11) return null;
  return [1, ...rows];
}
export function eventMinute(event: { time?: number | null; addedTime?: number | null }): string | null {
  if (typeof event.time !== "number" || !Number.isFinite(event.time) || event.time < 0) return null;
  return String(event.time) + (typeof event.addedTime === "number" && event.addedTime > 0 ? "+" + event.addedTime : "") + "′";
}
export function matchPhase(status: unknown): "live" | "finished" | "other" | "scheduled" {
  const s = String(status ?? "").toUpperCase();
  if (["LIVE","IN_PLAY","PAUSED","SUSPENDED","1H","2H","HT","ET","PEN","BREAK"].includes(s)) return "live";
  if (["FINISHED","FT","AET"].includes(s)) return "finished";
  if (["VOID","CANCELLED","POSTPONED","ABANDONED"].includes(s)) return "other";
  return "scheduled";
}

export function liveMatchMinute(status: unknown, elapsed: unknown): number | null {
  const phase = String(status ?? "").toUpperCase();
  return ["LIVE", "IN_PLAY", "1H", "2H", "ET"].includes(phase) ? validMatchMinute(elapsed) : null;
}
