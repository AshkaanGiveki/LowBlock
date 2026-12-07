import type { LiveIncident } from "./matchMonitor";
export type DetailChannel = "incidents" | "lineups" | "stats";
export const DETAIL_CHANNELS: DetailChannel[] = ["incidents", "lineups", "stats"];
export const finalFingerprint = (match: any) => match.status === "FINISHED" ? JSON.stringify([match.homeGoals, match.awayGoals]) : null;

/** Score equality is a consistency check, never a source for inventing events. */
export function incidentIntegrity(match: any, incidents: LiveIncident[] = [], archive?: any) {
  const goals = incidents.filter(e => e.type === "goal" && !e.isPenaltyShootout);
  const actual = { home: goals.filter(e => e.isHome === true).length, away: goals.filter(e => e.isHome === false).length };
  const expected = { home: match.homeGoals ?? null, away: match.awayGoals ?? null };
  const comparable = Number.isInteger(expected.home) && Number.isInteger(expected.away);
  const consistent = comparable && actual.home === expected.home && actual.away === expected.away && goals.every(e => typeof e.isHome === "boolean");
  const final = match.status === "FINISHED";
  const verified = final && consistent && archive?.fullSnapshot === true && archive?.verifiedFinal === finalFingerprint(match);
  return { state: verified ? "verified" : comparable && !consistent ? "incomplete" : "unverified", consistent, expectedGoals: expected, recordedGoals: actual };
}
export function detailRecoveryNeeds(match: any, details: any): DetailChannel[] {
  const final = match.status === "FINISHED";
  const fingerprint = finalFingerprint(match);
  const expectedMatch = final ? match : { ...match, homeGoals: details?.score?.home ?? match.homeGoals, awayGoals: details?.score?.away ?? match.awayGoals };
  return DETAIL_CHANNELS.filter(kind => {
    const meta = details?.channelArchive?.[kind];
    if (kind === "incidents") return final ? incidentIntegrity(expectedMatch, details?.incidents, meta).state !== "verified" : !meta?.fullSnapshot || (expectedMatch.homeGoals != null && !incidentIntegrity(expectedMatch, details?.incidents).consistent);
    const present = kind === "lineups" ? details?.lineups?.home?.players?.length >= 11 && details?.lineups?.away?.players?.length >= 11 : details?.stats?.some((g: any) => g.items?.length);
    return !present || (final && (!meta?.fullSnapshot || meta?.verifiedFinal !== fingerprint));
  });
}
export function archiveFrameTimestamp(payload: any, fallback = Date.now()): number {
  const value = Number(payload?.timestamp);
  return Number.isFinite(value) && value > 0 && value <= fallback + 300000 ? value : fallback;
}

export function matchDetailQuality(match: any, details: any) {
  const expectedMatch = match.status === "FINISHED" ? match : { ...match, homeGoals: details?.score?.home ?? match.homeGoals, awayGoals: details?.score?.away ?? match.awayGoals };
  return { incidents: incidentIntegrity(expectedMatch, details?.incidents, details?.channelArchive?.incidents) };
}
