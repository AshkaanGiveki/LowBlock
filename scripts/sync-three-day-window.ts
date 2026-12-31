import { getDb, closeMongo } from "../lib/db/mongo";
import { appDateKey, providerDateKeys } from "../lib/football/scheduleWindow";
import { fetchSportsApi } from "../lib/football/sportsapi/rest";
import { normalizeSportsApiMatch } from "../lib/football/sportsapi/normalizer";
import { SportsApiFootballProvider } from "../lib/football/sportsapi/provider";
import { ensureCurrentH2HLeagues, getH2HWeek, refreshActiveH2HResults } from "../lib/domain/h2h";
import { runLeaderboardEngine } from "../lib/scoring/scoreEngine";

async function main() {
  const db = await getDb();
  const provider = new SportsApiFootballProvider();
  const dates = providerDateKeys(new Date());
  let restRequests = 0;
  let saved = 0;

  try {
    for (const date of dates) {
      const cached = await db.collection<any>("sportsApiDailyFixtures").findOne({ dateString: date });
      let rows = Array.isArray(cached?.data?.events) && cached?.data?.complete === true
        ? cached.data.events
        : null;
      let source = "persisted-cache";

      if (!rows) {
        if (restRequests >= 3) throw new Error("three-request safety limit reached");
        const response = await fetchSportsApi<any>(`/api/schedule/${date}`, { page: "1" });
        restRequests += 1;
        if (response.error || response.success === false) {
          throw new Error(`SportsAPI request failed for ${date}: ${response.error?.message ?? "unknown error"}`);
        }
        rows = response.events ?? (Array.isArray(response.data) ? response.data : []);
        source = "rest-page-1";
      }

      const matches = rows
        .map((row: any) => normalizeSportsApiMatch(row))
        .filter(Boolean);
      saved += await provider.saveMatches(db, matches as any);
      console.log(JSON.stringify({ type: "lowblock.three_request_sync_date", date, source, rows: rows.length, normalized: matches.length }));
    }

    const today = appDateKey(new Date());
    const tomorrow = appDateKey(new Date(Date.now() + 86_400_000));
    const todaySchedule = await ensureCurrentH2HLeagues(db, { sourceDate: today, batchIndex: 0, batchSize: 1000 });
    const tomorrowSchedule = await ensureCurrentH2HLeagues(db, { sourceDate: tomorrow, batchIndex: 0, batchSize: 1000 });
    const currentWeek = getH2HWeek().key;
    const previousWeek = getH2HWeek(new Date(), -1).key;
    const [previousWeekResults, currentWeekResults] = await Promise.all([
      refreshActiveH2HResults(db, previousWeek),
      refreshActiveH2HResults(db, currentWeek),
    ]);

    let batchIndex = 0;
    let scoreBatches = 0;
    while (true) {
      const result = await runLeaderboardEngine({ recentOnly: true, batchIndex, batchSize: 5 });
      if (!("hasMore" in result)) throw new Error("Expected a batched leaderboard result");
      scoreBatches += 1;
      console.log(JSON.stringify({ type: "lowblock.three_request_sync_scores", ...result }));
      if (!result.hasMore) break;
      batchIndex += 1;
    }

    console.log(JSON.stringify({
      type: "lowblock.three_request_sync_complete",
      dates,
      restRequests,
      saved,
      scoreBatches,
      h2h: { todaySchedule, tomorrowSchedule, previousWeekResults, currentWeekResults },
    }));
  } finally {
    await closeMongo();
  }
}

main().catch((error) => {
  console.error("three_request_sync_failed", error);
  process.exit(1);
});
