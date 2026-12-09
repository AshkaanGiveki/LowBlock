import { getDb } from "@/lib/db/mongo";
import { flushFinishedMatchScoring } from "./scoringBatch";

/** Drain scored-result work from daily REST imports. Live updates are socket-only. */
export async function reconcileSportsApiResults() {
  if (process.env.FOOTBALL_DATA_PROVIDER !== "sportsapi") return { enabled: false };
  const db = await getDb();
  const now = new Date();
  // Recover the outbox after a crash between canonical upsert and enqueue.
  const pending = await db.collection<any>("matches").find({ provider: "sportsapi", status: "FINISHED", resultSource: "rest",
    $expr: { $ne: ["$resultFingerprint", { $ifNull: ["$resultScoredFingerprint", null] }] },
  }).sort({ kickoffAt: -1 }).limit(100).toArray();
  if (pending.length) await db.collection<any>("liveFinishedScoringQueue").bulkWrite(pending.map((match) => ({ updateOne: {
    filter: { _id: match.providerMatchId }, update: { $set: { matchId: match.providerMatchId, revision: match.resultFingerprint, updatedAt: now } }, upsert: true,
  } })), { ordered: false });
  await flushFinishedMatchScoring();
  return { enabled: true, pending: pending.length };
}
