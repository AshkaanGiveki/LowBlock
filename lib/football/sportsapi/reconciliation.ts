import { getDb } from "@/lib/db/mongo";
import { fetchSportsApi } from "./rest";
import { normalizeSportsApiMatch } from "./normalizer";
import { SportsApiFootballProvider } from "./provider";
import { flushFinishedMatchScoring } from "./scoringBatch";
import { invalidateCompetitionCaches } from "@/lib/domain/cache";
import { nextRestResultCheck } from "./authority";
import { randomUUID } from "node:crypto";
import { getMatchMonitorService } from "./matchMonitor";

const MINUTE = 60_000;

/**
 * Repair only finished fixtures whose persisted incident archive cannot
 * explain the authoritative final score. This is intentionally bounded so a
 * provider outage or a large historical backlog cannot consume the daily
 * request reserve.
 */
async function repairMissingIncidents(db: any, now: Date): Promise<number> {
  const from = new Date(now.getTime() - 7 * 24 * 60 * MINUTE);
  const fixtures = await db.collection("matches").find({
    provider: "sportsapi", duplicateOf: { $exists: false }, rawApiResponse: { $exists: true },
    status: "FINISHED", kickoffAt: { $gte: from, $lte: now },
  }).project({ providerMatchId: 1, homeGoals: 1, awayGoals: 1, rawApiResponse: 1 }).sort({ kickoffAt: -1 }).limit(500).toArray();
  if (!fixtures.length) return 0;
  const ids = fixtures.map((row: any) => String(row.providerMatchId));
  const details = await db.collection("matchDetails").find(
    { provider: "sportsapi", matchId: { $in: ids } },
    { projection: { matchId: 1, incidents: 1, score: 1 } },
  ).toArray();
  const byId = new Map((details as any[]).map((row: any) => [String(row.matchId), row]));
  const targets = fixtures.filter((fixture: any) => {
    const incidents = byId.get(String(fixture.providerMatchId))?.incidents;
    const goals = Array.isArray(incidents)
      ? incidents.filter((event: any) => String(event?.type ?? event?.incidentType ?? "").toLowerCase().includes("goal")).length
      : 0;
    const storedHome = Number(fixture.homeGoals ?? byId.get(String(fixture.providerMatchId))?.score?.home);
    const storedAway = Number(fixture.awayGoals ?? byId.get(String(fixture.providerMatchId))?.score?.away);
    const raw = fixture.rawApiResponse?.event ?? fixture.rawApiResponse ?? {};
    const rawHome = Number(raw.homeScore?.current ?? raw.homeScore?.normaltime ?? raw.homeScore);
    const rawAway = Number(raw.awayScore?.current ?? raw.awayScore?.normaltime ?? raw.awayScore);
    const expectedGoals = (Number.isFinite(storedHome) ? storedHome : (Number.isFinite(rawHome) ? rawHome : 0))
      + (Number.isFinite(storedAway) ? storedAway : (Number.isFinite(rawAway) ? rawAway : 0));
    // If legacy rows lack a score field, a one- or two-row archive is still a
    // strong signal of a dropped snapshot. The endpoint is cheap and the
    // repair batch is capped, so prefer a complete no-goal archive over a
    // permanently uncertain one.
    return goals < expectedGoals || (expectedGoals === 0 && (incidents?.length ?? 0) < 3);
  }).slice(0, 4);
  console.info("[SportsAPI] Incident archive audit", {
    fixtures: fixtures.length,
    details: details.length,
    targets: targets.map((row: any) => String(row.providerMatchId)),
  });
  if (!targets.length) return 0;
  const monitor = getMatchMonitorService();
  let repaired = 0;
  for (const fixture of targets) {
    const id = String(fixture.providerMatchId);
    const response: any = await fetchSportsApi(`/api/match/${id}/incidents`, {}, "incident-repair");
    const incidents = response.incidents ?? response.data?.incidents ?? response.events ?? response.data?.events ?? (Array.isArray(response.data) ? response.data : []);
    if (!Array.isArray(incidents) || !incidents.length) continue;
    monitor.handleWsMessage(`match:${id}:incidents`, {
      type: "snapshot", channel: `match:${id}:incidents`, data: { incidents }, __lowblockRecovery: true,
    });
    repaired++;
  }
  return repaired;
}

/** Recover lineups for near-kickoff/live fixtures when their socket channel
 * was not admitted or the provider did not replay its snapshot. */
async function repairMissingLineups(db: any, now: Date): Promise<number> {
  const fixtures = await db.collection("matches").find({
    provider: "sportsapi", duplicateOf: { $exists: false }, rawApiResponse: { $exists: true },
    status: { $in: ["SCHEDULED", "LIVE", "IN_PLAY", "PAUSED", "HALFTIME", "BREAK", "SUSPENDED"] },
    kickoffAt: { $lte: new Date(now.getTime() + 90 * MINUTE), $gte: new Date(now.getTime() - 24 * 60 * MINUTE) },
  }).project({ providerMatchId: 1 }).sort({ kickoffAt: 1 }).limit(80).toArray();
  if (!fixtures.length) return 0;
  const ids = fixtures.map((row: any) => String(row.providerMatchId));
  const details = await db.collection("matchDetails").find(
    { provider: "sportsapi", matchId: { $in: ids } },
    { projection: { matchId: 1, lineups: 1 } },
  ).toArray();
  const byId = new Map((details as any[]).map((row: any) => [String(row.matchId), row]));
  const targets = fixtures.filter((fixture: any) => {
    const lineups = byId.get(String(fixture.providerMatchId))?.lineups;
    return (lineups?.home?.players?.length ?? 0) < 11 || (lineups?.away?.players?.length ?? 0) < 11;
  }).slice(0, 2);
  let repaired = 0;
  const monitor = getMatchMonitorService();
  for (const fixture of targets) {
    const id = String(fixture.providerMatchId);
    const response: any = await fetchSportsApi(`/api/match/${id}/lineups`, {}, "rich-repair");
    const lineups = response.lineups ?? response.data?.lineups ?? response.match?.lineups ?? response.data;
    if (!lineups || typeof lineups !== "object") continue;
    monitor.handleWsMessage(`match:${id}:lineups`, {
      type: "snapshot", channel: `match:${id}:lineups`, data: { lineups }, __lowblockRecovery: true,
    });
    repaired++;
  }
  return repaired;
}

/** Worker-owned REST reconciliation; independent of socket traffic/ownership. */
export async function reconcileSportsApiResults(now = new Date()) {
  if (process.env.FOOTBALL_DATA_PROVIDER !== "sportsapi") return { enabled: false };
  const db = await getDb();
  const owner = randomUUID();
  const leases = db.collection<any>("lowblockWorkerLeases");
  const key = "rest-fixture-reconciliation";
  await leases.updateOne({ _id: key }, { $setOnInsert: { expiresAt: new Date(0) } }, { upsert: true });
  // The worker ticks once per minute. Keep the lease just beyond one tick so
  // a concurrent worker cannot duplicate work, without turning a transient
  // incident backlog into a five-minute-per-batch queue.
  const lease = await leases.findOneAndUpdate({ _id: key, expiresAt: { $lte: now } },
    { $set: { owner, expiresAt: new Date(now.getTime() + MINUTE) } }, { returnDocument: "after" });
  if (lease?.owner !== owner) return { skipped: "leased" };
  try {
    // No age cutoff: an unresolved row stays in the repair queue until REST
    // confirms its lifecycle, even after it leaves the visible date window.
    const due = await db.collection<any>("matches").find({
      provider: "sportsapi", duplicateOf: { $exists: false }, rawApiResponse: { $exists: true },
      // Reconcile started fixtures immediately when their socket snapshot was
      // missed; waiting 115 minutes left kickoff/elapsed frozen as SCHEDULED.
      kickoffAt: { $lt: now },
      $and: [
        { $or: [{ restNextCheckAt: { $exists: false } }, { restNextCheckAt: { $lte: now } }] },
        { $or: [
          { status: { $nin: ["FINISHED", "VOID", "CANCELLED", "POSTPONED"] } },
          { status: "FINISHED", resultSource: { $ne: "rest" } },
          // One later REST audit catches provider corrections after first FT.
          { status: "FINISHED", $expr: { $lt: ["$resultVerifiedAt", { $add: ["$kickoffAt", 6 * 60 * MINUTE] }] } },
        ] },
      ],
    }).sort({ restNextCheckAt: 1, kickoffAt: -1 }).limit(1).toArray();
    // A started fixture left as SCHEDULED is the highest-risk stale state:
    // prioritize it ahead of older unresolved rows so elapsed/status cannot
    // remain hidden behind the normal historical queue.
    const started = await db.collection<any>("matches").find({
      provider: "sportsapi", duplicateOf: { $exists: false }, rawApiResponse: { $exists: true },
      status: "SCHEDULED", kickoffAt: { $lt: now },
      $or: [{ restNextCheckAt: { $exists: false } }, { restNextCheckAt: { $lte: now } }],
    }).sort({ kickoffAt: 1 }).limit(1).toArray();
    const target = started[0] ?? due[0];
    let updated = 0;
    if (target) {
      const raw = target.rawApiResponse?.event ?? target.rawApiResponse;
      const tournamentId = raw?.tournament?.uniqueTournament?.id;
      const seasonId = raw?.season?.id;
      const useGroup = tournamentId && seasonId && !target.restNeedsDetail;
      const path = useGroup
        ? `/api/tournament/${tournamentId}/season/${seasonId}/events/last/0`
        : `/api/match/${target.providerMatchId}`;
      const observedAt = new Date();
      const response: any = await fetchSportsApi(path);
      const event = response.match ?? response.event ?? response.data?.event ?? response.data?.match;
      const events = useGroup ? response.events ?? response.data?.events : event ? [event] : [];
      if (response.success === false || response.error || !Array.isArray(events)) {
        await db.collection("matches").updateOne({ _id: target._id }, { $set: {
          restNextCheckAt: new Date(now.getTime() + (response.error?.code === 429 ? 60 : 15) * MINUTE),
          restLastError: response.error?.message ?? "Invalid result response", restNeedsDetail: true,
        } });
      } else {
        const matches = events.map(normalizeSportsApiMatch).filter((x): x is NonNullable<typeof x> => x !== null);
        updated = await new SportsApiFootballProvider().saveMatches(db, matches, observedAt);
        const matched = matches.some((match: any) => match.providerMatchId === target.providerMatchId);
        const ids = matches.map((match: any) => match.providerMatchId);
        if (ids.length) await db.collection("matches").bulkWrite(matches.map(match => ({ updateOne: {
          filter: { provider: "sportsapi", providerMatchId: match.providerMatchId },
          update: { $set: { restNextCheckAt: nextRestResultCheck(match, now) }, $unset: { restLastError: "", restNeedsDetail: "" } },
        } })), { ordered: false });
        if (!matched) await db.collection("matches").updateOne({ _id: target._id },
          { $set: { restNeedsDetail: true, restNextCheckAt: now } });
        invalidateCompetitionCaches();
      }
    }
    // Recover the outbox after a crash between canonical upsert and enqueue.
    const pending = await db.collection<any>("matches").find({ provider: "sportsapi", status: "FINISHED", resultSource: "rest",
      $expr: { $ne: ["$resultFingerprint", { $ifNull: ["$resultScoredFingerprint", null] }] },
    }).sort({ kickoffAt: -1 }).limit(100).toArray();
    if (pending.length) await db.collection<any>("liveFinishedScoringQueue").bulkWrite(pending.map((match) => ({ updateOne: {
      filter: { _id: match.providerMatchId }, update: { $set: { matchId: match.providerMatchId, revision: match.resultFingerprint, updatedAt: now } }, upsert: true,
    } })), { ordered: false });
    const incidentRepairs = await repairMissingIncidents(db, now).catch((error) => {
      console.error("[SportsAPI] Incident archive repair failed:", error);
      return 0;
    });
    const lineupRepairs = await repairMissingLineups(db, now).catch((error) => {
      console.error("[SportsAPI] Lineup archive repair failed:", error);
      return 0;
    });
    await flushFinishedMatchScoring();
    return { enabled: true, target: target?.providerMatchId ?? null, updated, pending: pending.length, incidentRepairs, lineupRepairs };
  } finally {
    // Independent of worker loop frequency and process restarts.
    await leases.updateOne({ _id: key, owner }, { $set: { expiresAt: new Date(Date.now() + MINUTE) } });
  }
}
