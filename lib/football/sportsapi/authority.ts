/** REST verification is required before a SportsAPI result can be settled. */
export function restResultFingerprint(match: { status: string; homeGoals: number | null; awayGoals: number | null }) {
  return match.status === "FINISHED" && Number.isInteger(match.homeGoals) && Number.isInteger(match.awayGoals) &&
    match.homeGoals! >= 0 && match.awayGoals! >= 0
    ? JSON.stringify([match.status, match.homeGoals, match.awayGoals]) : null;
}

/** Live socket observations may enrich display but never declare a final. */
export function publicMatchScore(match: any, observation?: any) {
  const terminal = ["FINISHED", "VOID", "CANCELLED", "POSTPONED"].includes(match.status);
  const future = new Date(match.kickoffAt).getTime() > Date.now();
  if (terminal || future || !observation) return {
    home: future ? null : match.homeGoals ?? null,
    away: future ? null : match.awayGoals ?? null,
    status: match.status,
    elapsed: future ? null : match.elapsed ?? null,
    providerMinute: match.providerMinute,
    penalties: { home: match.homePenaltyGoals ?? null, away: match.awayPenaltyGoals ?? null },
  };
  return {
    ...observation,
    // A socket's final whistle remains provisional until REST confirms it.
    status: ["FINISHED", "FT", "AET", "AP"].includes(observation.status) ? "LIVE" : observation.status === "SCHEDULED" ? match.status : observation.status,
    home: observation.home ?? match.homeGoals ?? null,
    away: observation.away ?? match.awayGoals ?? null,
  };
}

/** Audit a new final once after six hours, rather than polling it every hour. */
export function nextRestResultCheck(match: { status: string; kickoffAt: Date | string }, now: Date) {
  return new Date(match.status === "FINISHED"
    ? Math.max(now.getTime() + 60 * 60_000, new Date(match.kickoffAt).getTime() + 6 * 60 * 60_000)
    : now.getTime() + 15 * 60_000);
}
