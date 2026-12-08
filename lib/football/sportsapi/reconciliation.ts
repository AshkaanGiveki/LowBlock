import { getDb } from "@/lib/db/mongo";
import { fetchSportsApi } from "./rest";
import { normalizeSportsApiMatch } from "./normalizer";
import { SportsApiFootballProvider } from "./provider";
import { flushFinishedMatchScoring } from "./scoringBatch";
import { invalidateCompetitionCaches } from "@/lib/domain/cache";
import { nextRestResultCheck } from "./authority";
import { randomUUID } from "node:crypto";

const MINUTE = 60_000;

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
    }).sort({ kickoffAt: -1 }).limit(1).toArray();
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
          restNextCheckAt: new Date(now.getTime() + 60 * MINUTE),
          restLastError: response.error?.message ?? "Invalid result response", restNeedsDetail: true,
        } });
      } else {
        const matches = events.map(normalizeSportsApiMatch).filter((x): x is NonNullable<typeof x> => x !== null);
        updated = await new SportsApiFootballProvider().saveMatches(db, matches, observedAt);
        const matched = matches.some((match: any) => match.providerMatchId === target.providerMatchId);
        const ids = matches.map((match: any) => match.providerMatchId);
        if (ids.length) await db.collection("matches").bulkWrite(matches.map(match => ({ updateOne: {
          filter: { provider: "sportsapi", providerMatchId: match.providerMatchId },
          update: { $set: { restNextCheckAt: nextRestResultCheck(match, now) }, $unset: { restLastError: "", restNeedsDetail: "", restUnmatchedCount: "" } },
        } })), { ordered: false });
        if (!matched) await db.collection("matches").updateOne({ _id: target._id }, {
          $set: {
            restNeedsDetail: true,
            // A group response may legitimately omit the requested fixture, so
            // allow one immediate detail lookup. If the detail response also
            // cannot produce the matching supported event, back off for six
            // hours instead of consuming the complete daily result allowance.
            restNextCheckAt: new Date(now.getTime() + (useGroup ? 0 : 6 * 60) * MINUTE),
            restLastError: useGroup
              ? "Tournament response omitted target; detail verification required"
              : "Provider detail did not return the matching supported fixture",
          },
          $inc: { restUnmatchedCount: 1 },
        });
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
    await flushFinishedMatchScoring();
    return { enabled: true, target: target?.providerMatchId ?? null, updated, pending: pending.length };
  } finally {
    // Independent of worker loop frequency and process restarts.
    await leases.updateOne({ _id: key, owner }, { $set: { expiresAt: new Date(Date.now() + MINUTE) } });
  }
}
