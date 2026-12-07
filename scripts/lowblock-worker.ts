import { closeMongo, ensureH2HIndexes, ensureIndexes } from "../lib/db/mongo";
import { runWorkerCycle } from "../lib/worker/localWorker";

const once = process.argv.includes("--once");
const intervalMs = Math.max(15_000, Number(process.env.WORKER_INTERVAL_MS || 60_000));
let cycleInProgress = false;

async function cycle() {
  // A slow external provider or logo request must not launch overlapping
  // worker passes that race SuperLeague publication or overwhelm MongoDB.
  if (cycleInProgress) {
    console.info(JSON.stringify({ type: "lowblock.worker.cycle_skipped", reason: "previous_cycle_running" }));
    return;
  }
  cycleInProgress = true;
  try {
    if (!once && process.env.LOWBLOCK_LIVE_INGESTION_WORKER === "true") {
      const { flushFinishedMatchScoring } = await import("../lib/football/sportsapi/scoringBatch");
      await flushFinishedMatchScoring();
    }
    const result = await runWorkerCycle();
    console.log(JSON.stringify({ worker: "lowblock", at: new Date().toISOString(), ...result }));
  } catch (error) {
    console.error("lowblock_worker_cycle_failed", error);
  } finally {
    cycleInProgress = false;
  }
}

async function main() {
  console.info(JSON.stringify({
    type: "lowblock.worker.started",
    pid: process.pid,
    once,
    intervalMs,
    timezone: process.env.APP_TIMEZONE || "Asia/Tehran",
    provider: process.env.FOOTBALL_DATA_PROVIDER || "unset",
  }));
  await ensureIndexes();
  await ensureH2HIndexes();
  if (!once && process.env.FOOTBALL_DATA_PROVIDER === "sportsapi" && process.env.VERCEL !== "1") {
    const { startLiveIngestionOwnership } = await import("../lib/football/sportsapi/ownerLease");
    await startLiveIngestionOwnership();
  }
  if (!once && process.env.FOOTBALL_DATA_PROVIDER === "sportsapi") {
    const { runDetailRecoveryCycle } = await import("../lib/football/sportsapi/detailRecovery");
    const recoverDetails = () => { void runDetailRecoveryCycle().then(result => {
      if (!(result as any).skipped) console.info(JSON.stringify({ type: "lowblock.details.recovery", ...result }));
    }).catch(error => console.error("detail_recovery_failed", error)); };
    recoverDetails();
    const detailTimer = setInterval(recoverDetails, 20_000); detailTimer.unref?.();
  }
  if (!once && process.env.FOOTBALL_DATA_PROVIDER === "sportsapi") {
    const { getDb } = await import("../lib/db/mongo");
    const { getSportsApiWsManager, isSportsApiRealtimeEnabled } = await import("../lib/football/sportsapi/ws");
    const { getMatchMonitorService } = await import("../lib/football/sportsapi/matchMonitor");
    let healthRunning = false;
    const recordHealth = async () => {
      if (healthRunning) return; healthRunning = true;
      try {
        const db = await getDb();
        await db.collection<any>("liveIngestionHealth").updateOne({ _id: "sportsapi" }, { $set: {
          at: new Date(), pid: process.pid, owner: isSportsApiRealtimeEnabled(),
          ...getSportsApiWsManager().getStatus(), ...getMatchMonitorService().getMetrics(),
        } }, { upsert: true });
      } catch (error) { console.error("live_health_write_failed", error instanceof Error ? error.name : "Error"); }
      finally { healthRunning = false; }
    };
    void recordHealth(); const healthTimer = setInterval(() => { void recordHealth(); }, 15_000); healthTimer.unref?.();
  }
  console.info(JSON.stringify({ type: "lowblock.worker.ready", pid: process.pid }));
  // Historical intelligence is materialized by the worker, not computed for viewers.
  let intelligenceRefreshRunning = false;
  const refreshIntelligence = async () => {
    if (intelligenceRefreshRunning || process.env.MATCH_INTELLIGENCE_WORKER_ENABLED !== "true") return;
    intelligenceRefreshRunning = true;
    let runKey: string | null = null;
    let runDb: Awaited<ReturnType<typeof import("../lib/db/mongo").getDb>> | null = null;
    try {
      const { getDb } = await import("../lib/db/mongo");
      const { refreshLocalMatchIntelligence } = await import("../lib/football/intelligence/history");
      const { syncVerifiedSportsApiStandings } = await import("../lib/football/intelligence/standings");
      const db = await getDb();
      const now = new Date();
      const key = now.toISOString().slice(0, 13);
      // A restart or second worker cannot duplicate the same hourly refresh.
      const claimed = await db.collection<any>("footballIntelligenceRefreshRuns").updateOne({ _id: key }, { $setOnInsert: { createdAt: now, status: "RUNNING" } }, { upsert: true });
      if (!claimed.upsertedCount) return;
      runKey = key;
      runDb = db;
      const officialTables = await syncVerifiedSportsApiStandings(db);
      const results = await refreshLocalMatchIntelligence(db);
      // Provider-first history is optional and strictly bounded to 18 extra
      // REST attempts/day within the shared 60/100 provider quota. Never
      // fetch history from viewer requests or the isolated preview.
      const { syncSportsApiProviderHistory } = await import("../lib/football/intelligence/providerHistory");
      const providerHistory = await syncSportsApiProviderHistory(db);
      console.info(JSON.stringify({ type: "lowblock.intelligence.provider_history", ...providerHistory }));
      console.info(JSON.stringify({ type: "lowblock.intelligence.official_standings", ...officialTables }));
      console.info(JSON.stringify({ type: "lowblock.intelligence.refreshed", ...results }));
      await db.collection<any>("footballIntelligenceRefreshRuns").updateOne({ _id: key }, { $set: { status: "DONE", finishedAt: new Date() } });
    } catch (error) {
      console.error("lowblock_intelligence_refresh_failed", error);
      if (runDb && runKey) await runDb.collection<any>("footballIntelligenceRefreshRuns").updateOne({ _id: runKey }, { $set: { status: "FAILED", finishedAt: new Date() } }).catch(() => undefined);
    }
    finally { intelligenceRefreshRunning = false; }
  };
  // The core football cycle gets first priority on provider quota.
  await cycle();
  if (!once) {
    await refreshIntelligence();
    // Every hour; historic snapshots remain in MongoDB between worker cycles.
    const historicalTimer = setInterval(refreshIntelligence, 60 * 60_000);
    historicalTimer.unref?.();
  }
  if (once) return;
  const timer = setInterval(cycle, intervalMs);
  // Keep the worker process alive across the overnight schedule window.
  // An unresolved Promise does not keep Node alive when the interval is
  // unref'ed, so the old code could silently exit between cycles.
  await new Promise<void>(() => undefined);
}

main().catch((error) => {
  console.error("lowblock_worker_failed", error);
  process.exitCode = 1;
}).finally(async () => {
  if (once) await closeMongo();
});
