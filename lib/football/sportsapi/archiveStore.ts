import type { Db } from "mongodb";
import { mergeArchivedIncidents, mergeArchivedLineups, mergeArchivedStats } from "./archiveMerge";
import { archiveFrameTimestamp, finalFingerprint, incidentIntegrity, type DetailChannel } from "./detailIntegrity";

export type ArchiveInput = { kind: DetailChannel; value: any; raw: any; fullSnapshot: boolean; receivedAt: Date; source?: "websocket" | "rest-recovery" };
export async function ensureArchiveRecord(db: Db, matchId: string) {
  const records = db.collection<any>("matchDetails");
  if (!await records.findOne({ provider: "sportsapi", matchId }, { projection: { _id: 1 } })) {
    try {
      await records.updateOne({ _id: "sportsapi:" + matchId }, { $setOnInsert: { provider: "sportsapi", matchId, createdAt: new Date() } }, { upsert: true });
    } catch (error: any) { if (error.code !== 11000) throw error; }
  }
}
/** The sole rich-data writer. CAS prevents reconnect/recovery races losing data. */
export async function persistArchivedChannel(db: Db, match: any, input: ArchiveInput): Promise<boolean> {
  const identity = { provider: "sportsapi", matchId: String(match.providerMatchId) };
  const records = db.collection<any>("matchDetails");
  await ensureArchiveRecord(db, identity.matchId);
  const timestamp = archiveFrameTimestamp(input.raw, input.receivedAt.getTime());
  for (let attempt = 0; attempt < 5; attempt++) {
    const previous = await records.findOne(identity);
    if (!previous) throw new Error("Archive disappeared during persistence");
    const meta = previous.channelArchive?.[input.kind];
    if (meta?.providerTimestamp > timestamp) return false;
    const value = input.kind === "incidents" ? mergeArchivedIncidents(previous.incidents ?? [], input.value, input.fullSnapshot)
      : input.kind === "lineups" ? mergeArchivedLineups(previous.lineups, input.value)
      : input.fullSnapshot && input.value.length ? input.value : mergeArchivedStats(previous.stats ?? [], input.value);
    // A stale upstream cache can label a truncated response a full snapshot.
    // Retain an already verified archive rather than replacing eleven goals by one.
    if (input.kind === "incidents" && match.status === "FINISHED" &&
        incidentIntegrity(match, previous.incidents, meta).state === "verified" && !incidentIntegrity(match, value).consistent) {
      await records.updateOne({ _id: previous._id }, { $set: { "archiveRejected.incidents": { at: input.receivedAt, reason: "FINAL_GOAL_MISMATCH", providerTimestamp: timestamp } } });
      return false;
    }
    const complete = input.kind === "incidents" ? incidentIntegrity(match, value).consistent
      : input.kind === "lineups" ? value?.home?.players?.length >= 11 && value?.away?.players?.length >= 11
      : value?.some((g: any) => g.items?.length);
    const channel = { receivedAt: input.receivedAt, providerTimestamp: timestamp, source: input.source ?? "websocket",
      mode: input.fullSnapshot ? "snapshot" : "update", fullSnapshot: input.fullSnapshot,
      verifiedFinal: input.fullSnapshot && complete ? finalFingerprint(match) : null };
    const changed = await records.updateOne({ _id: previous._id,
      archiveRevision: previous.archiveRevision === undefined ? { $exists: false } : previous.archiveRevision }, { $set: {
        [input.kind]: value, ["rawProviderPayload." + input.kind]: input.raw, ["channelArchive." + input.kind]: channel,
        archiveRevision: (previous.archiveRevision ?? 0) + 1, updatedAt: new Date(),
      } });
    if (changed.matchedCount) return true;
  }
  throw new Error("Concurrent archive update; retry retained in ingestion buffer");
}
