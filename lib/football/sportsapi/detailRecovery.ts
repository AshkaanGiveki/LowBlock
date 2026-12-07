import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { getDb } from "@/lib/db/mongo";
import { WOMENS_FIXTURE_MONGO_EXCLUSIONS } from "../fixtureEligibility";
import { getSportsApiWsManager, isSportsApiRealtimeEnabled } from "./ws";
import { normalizeIncidents } from "./incidents";
import { normalizeLineups, normalizeStats } from "./normalizeLive";
import { detailRecoveryNeeds, DETAIL_CHANNELS, finalFingerprint, incidentIntegrity, type DetailChannel } from "./detailIntegrity";
import { persistArchivedChannel } from "./archiveStore";
import { fetchSportsApi, getSportsApiQuota } from "./rest";

let running = false;
let lastScan = 0;
const OWNER = randomUUID();
const MINUTE = 60_000;

export async function enqueueDetailRecovery(db: Db, match: any, details: any, force = false) {
  const needs = force ? DETAIL_CHANNELS : detailRecoveryNeeds(match, details);
  if (!needs.length) return false;
  const jobs = db.collection<any>("matchDetailRecovery");
  const _id = "sportsapi:" + match.providerMatchId;
  const prior = await jobs.findOne({ _id });
  const fingerprint = finalFingerprint(match);
  if (prior && prior.finalFingerprint === fingerprint && !force) return false;
  const now = new Date();
  await jobs.updateOne({ _id }, { $set: { matchId: match.providerMatchId, provider: "sportsapi", needs,
    finalFingerprint: fingerprint, revision: randomUUID(), attempts: 0, auditPass: 0, nextAttemptAt: now, updatedAt: now,
    priority: incidentIntegrity(match, details?.incidents).state === "incomplete" ? 0 : 1,
  }, $setOnInsert: { createdAt: now }, $unset: { leaseUntil: "", owner: "", forceRefresh: "" } }, { upsert: true });
  return true;
}

/** Only retained provider fixtures are scanned; incomplete jobs never expire. */
export async function scanDetailArchives(db: Db) {
  const now = Date.now();
  const matches = await db.collection<any>("matches").find({ provider: "sportsapi", duplicateOf: { $exists: false },
    rawApiResponse: { $exists: true }, $nor: WOMENS_FIXTURE_MONGO_EXCLUSIONS,
    status: { $in: ["FINISHED", "LIVE", "PAUSED", "HALFTIME", "SCHEDULED"] },
    kickoffAt: { $gte: new Date(now - 7 * 86400000), $lte: new Date(now) },
  }).sort({ kickoffAt: -1 }).toArray();
  const details = await db.collection<any>("matchDetails").find({ provider: "sportsapi", matchId: { $in: matches.map(m => m.providerMatchId) } },
    { projection: { matchId: 1, score: 1, incidents: 1, lineups: 1, stats: 1, channelArchive: 1 } }).toArray();
  const byId = new Map(details.map(d => [d.matchId, d]));
  let queued = 0;
  for (const match of matches) if (await enqueueDetailRecovery(db, match, byId.get(match.providerMatchId))) queued++;
  // Sweep older retained finals in bounded pages as well. A date window must
  // not make historical gaps permanently invisible after a long outage.
  const audits = db.collection<any>("detailRecoveryAudits");
  const checkpoint = await audits.findOne({ _id: "historical" });
  if (!checkpoint?.nextAt || new Date(checkpoint.nextAt).getTime() <= now) {
    const before = checkpoint?.before;
    const older = await db.collection<any>("matches").find({ provider: "sportsapi", status: "FINISHED",
      duplicateOf: { $exists: false }, rawApiResponse: { $exists: true }, $nor: WOMENS_FIXTURE_MONGO_EXCLUSIONS,
      kickoffAt: { $lt: new Date(now - 7 * 86400000) },
      ...(before ? { $or: [{ kickoffAt: { $lt: before.kickoffAt } }, { kickoffAt: before.kickoffAt, providerMatchId: { $lt: before.id } }] } : {}),
    }).sort({ kickoffAt: -1, providerMatchId: -1 }).limit(100).toArray();
    for (const match of older) {
      const detail = await db.collection<any>("matchDetails").findOne({ provider: "sportsapi", matchId: String(match.providerMatchId) });
      if (await enqueueDetailRecovery(db, match, detail)) {
        await db.collection<any>("matchDetailRecovery").updateOne({ _id: "sportsapi:" + match.providerMatchId }, { $set: { priority: 2 } }); queued++;
      }
    }
    const last = older.at(-1);
    await audits.updateOne({ _id: "historical" }, { $set: { before: older.length === 100 && last ? { kickoffAt: last.kickoffAt, id: last.providerMatchId } : null,
      nextAt: new Date(now + 60 * MINUTE), updatedAt: new Date() } }, { upsert: true });
  }
  return queued;
}

function normalizeChannel(kind: DetailChannel, payload: any) {
  if (payload?.data?.partial === true) return null;
  if (kind === "incidents") return normalizeIncidents(payload);
  let root = payload?.data ?? payload;
  if (root?.data && !root.home && !root.statistics) root = root.data;
  if (kind === "lineups") return normalizeLineups(root, null);
  const groups = normalizeStats(root); return groups.length ? groups : null;
}

async function restFallback(db: Db, matchId: string, kind: DetailChannel) {
  if (!isSportsApiRealtimeEnabled()) return null;
  if ((await getSportsApiQuota()).remaining === 0) return null;
  const day = new Date().toISOString().slice(0, 10);
  const counters = db.collection<any>("detailRecoveryQuota");
  await counters.updateOne({ _id: day }, { $setOnInsert: { used: 0 } }, { upsert: true });
  const allowed = await counters.findOneAndUpdate({ _id: day, used: { $lt: 6 } }, { $inc: { used: 1 } }, { returnDocument: "after" });
  if (!allowed) return null;
  const endpoint = kind === "stats" ? "statistics" : kind;
  const response: any = await fetchSportsApi(`/api/match/${matchId}/${endpoint}`, {}, "detail-recovery");
  if (response.success === false || response.error || (response.matchId != null && String(response.matchId) !== matchId)) return null;
  return { type: "snapshot", data: response, timestamp: Date.now() };
}

export async function recoverDetailJob(db: Db, job: any) {
  const identity = { provider: "sportsapi", providerMatchId: String(job.matchId), duplicateOf: { $exists: false }, rawApiResponse: { $exists: true } };
  const match = await db.collection<any>("matches").findOne(identity);
  if (!match) throw new Error("Recovery fixture is missing");
  const details = await db.collection<any>("matchDetails").findOne({ provider: "sportsapi", matchId: job.matchId });
  const needs = job.forceRefresh ? DETAIL_CHANNELS : detailRecoveryNeeds(match, details);
  const ws = getSportsApiWsManager();
  const failed: string[] = [];
  await Promise.all(needs.map(async kind => {
    let frame = await ws.requestSnapshot(`match:${job.matchId}:${kind}`);
    const declaredId = frame?.data?.matchId ?? frame?.data?.eventId;
    if (declaredId != null && String(declaredId) !== String(job.matchId)) frame = null;
    let value = frame ? normalizeChannel(kind, frame) : null;
    const mismatch = kind === "incidents" && match.status === "FINISHED" && value !== null && !incidentIntegrity(match, value as any).consistent;
    let source: "websocket" | "rest-recovery" = "websocket";
    if ((value === null || mismatch) && job.attempts >= 2) {
      frame = await restFallback(db, job.matchId, kind);
      value = frame ? normalizeChannel(kind, frame) : null;
      source = "rest-recovery";
    }
    if (value === null) { failed.push(kind + ":no-valid-snapshot"); return; }
    if (!isSportsApiRealtimeEnabled()) throw new Error("Ingestion lease lost during recovery");
    await persistArchivedChannel(db, match, { kind, value, raw: frame, fullSnapshot: true, receivedAt: new Date(), source });
  }));
  const currentMatch = await db.collection<any>("matches").findOne(identity);
  const current = await db.collection<any>("matchDetails").findOne({ provider: "sportsapi", matchId: job.matchId });
  const remaining = detailRecoveryNeeds(currentMatch, current);
  if (finalFingerprint(currentMatch) !== job.finalFingerprint) {
    await enqueueDetailRecovery(db, currentMatch, current, true);
    return { matchId: job.matchId, state: "result-changed", remaining };
  }
  const jobs = db.collection<any>("matchDetailRecovery");
  const filter = { _id: job._id, owner: OWNER, revision: job.revision };
  if (!remaining.length) {
    if (match.status === "FINISHED" && job.auditPass < 2) {
      await jobs.updateOne(filter, { $set: { forceRefresh: true, auditPass: job.auditPass + 1, nextAttemptAt: new Date(Date.now() + (job.auditPass === 0 ? 5 * MINUTE : 24 * 60 * MINUTE)), updatedAt: new Date() }, $unset: { leaseUntil: "", owner: "" } });
    } else await jobs.deleteOne(filter);
  } else {
    const delay = Math.min(30 * MINUTE, 15000 * 2 ** Math.min(job.attempts, 7));
    await jobs.updateOne(filter, { $set: { needs: remaining, nextAttemptAt: new Date(Date.now() + delay), updatedAt: new Date(), lastErrors: failed }, $unset: { leaseUntil: "", owner: "" } });
  }
  await db.collection("matchDetails").updateOne({ provider: "sportsapi", matchId: job.matchId }, { $set: {
    detailRecovery: { state: remaining.length ? "retrying" : "verified", remaining, attempts: job.attempts, checkedAt: new Date() },
  } });
  return { matchId: job.matchId, state: remaining.length ? "retrying" : "verified", remaining };
}

/** Independent of the notification/result loops and independent of viewers. */
export async function runDetailRecoveryCycle() {
  if (running || !isSportsApiRealtimeEnabled()) return { skipped: true };
  running = true;
  try {
    const db = await getDb();
    if (Date.now() - lastScan > MINUTE) { await scanDetailArchives(db); lastScan = Date.now(); }
    const jobs = db.collection<any>("matchDetailRecovery");
    const claimed: any[] = [];
    for (let i = 0; i < 4; i++) {
      const now = new Date();
      const job = await jobs.findOneAndUpdate({ nextAttemptAt: { $lte: now }, $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }] },
        { $set: { owner: OWNER, leaseUntil: new Date(now.getTime() + 90_000) }, $inc: { attempts: 1 } },
        { sort: { priority: 1, nextAttemptAt: 1 }, returnDocument: "after" });
      if (!job) break;
      claimed.push(job);
    }
    const results = await Promise.allSettled(claimed.map(job => recoverDetailJob(db, job)));
    for (let i = 0; i < results.length; i++) if (results[i].status === "rejected") {
      const error = (results[i] as PromiseRejectedResult).reason;
      await jobs.updateOne({ _id: claimed[i]._id, owner: OWNER, revision: claimed[i].revision }, { $set: { nextAttemptAt: new Date(Date.now() + MINUTE), lastError: error instanceof Error ? error.message : String(error) }, $unset: { leaseUntil: "", owner: "" } });
    }
    return { processed: claimed.length, results: results.map(r => r.status === "fulfilled" ? r.value : { error: String(r.reason) }) };
  } finally { running = false; }
}
