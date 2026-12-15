import { getDb } from "@/lib/db/mongo";
import { ensureCurrentH2HLeagues, getH2HWeek, isH2HEnabled, refreshActiveH2HResults } from "@/lib/domain/h2h";
import { getFootballProvider } from "@/lib/football/providerRegistry";
import { appDateKey, providerDateKeys } from "@/lib/football/scheduleWindow";
import { runLeaderboardEngine } from "@/lib/scoring/scoreEngine";

/**
 * The single, complete football recovery operation used by both the nightly
 * worker and manual operations. Every phase is idempotent and the operation
 * fails if any provider date could not be fetched, so a partial run cannot be
 * recorded as a successful night.
 */
export async function runCompleteDailyFootballCycle() {
  const startedAt = new Date();
  const dates = providerDateKeys(startedAt);
  const provider = getFootballProvider();

  console.info(JSON.stringify({ type: "lowblock.daily_recovery.started", provider: provider.name, dates, startedAt: startedAt.toISOString() }));
  const sync = await provider.sync({ deferScoring: true });
  const failedDates = sync.failedDates ?? [];
  if (failedDates.length) {
    throw new Error(`FOOTBALL_SYNC_INCOMPLETE: ${failedDates.join(", ")}`);
  }

  const db = await getDb();
  let h2h: unknown = { enabled: false };
  if (isH2HEnabled()) {
    const today = appDateKey(startedAt);
    const tomorrow = appDateKey(new Date(startedAt.getTime() + 86_400_000));
    // Generate both slates during the same daily run. Publication is atomic and
    // immutable, so reruns cannot replace a published slate or its predictions.
    const todaySchedule = await ensureCurrentH2HLeagues(db, { sourceDate: today, batchIndex: 0, batchSize: 1000 });
    const tomorrowSchedule = await ensureCurrentH2HLeagues(db, { sourceDate: tomorrow, batchIndex: 0, batchSize: 1000 });
    const currentWeekKey = getH2HWeek().key;
    const previousWeekKey = getH2HWeek(new Date(startedAt), -1).key;
    const [previousWeekResults, results] = await Promise.all([
      refreshActiveH2HResults(db, previousWeekKey),
      refreshActiveH2HResults(db, currentWeekKey),
    ]);
    h2h = { enabled: true, today, tomorrow, todaySchedule, tomorrowSchedule, previousWeekResults, results };
  }

  const scoring = await runLeaderboardEngine({ recentOnly: true, batchIndex: 0, batchSize: 5000 });
  const result = { ok: true, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), dates, sync, h2h, scoring };
  console.info(JSON.stringify({ type: "lowblock.daily_recovery.finished", ...result }));
  return result;
}
