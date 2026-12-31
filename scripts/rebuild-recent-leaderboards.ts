import { closeMongo } from "../lib/db/mongo";
import { runLeaderboardEngine } from "../lib/scoring/scoreEngine";

async function main() {
  let batchIndex = 0;
  let totalScores = 0;
  let totalLeaderboards = 0;
  try {
    while (true) {
      const result = await runLeaderboardEngine({
        recentOnly: true,
        batchIndex,
        batchSize: 5,
      });
      if (!("hasMore" in result)) throw new Error("Expected a batched leaderboard result");
      totalScores += Number(result.scores ?? 0) + Number(result.auditScoreUpdates ?? 0);
      totalLeaderboards += Number(result.leaderboards ?? 0);
      console.log(JSON.stringify({
        type: "lowblock.recent_leaderboard_batch",
        batchIndex,
        batchSize: result.batchSize,
        totalBatches: result.totalBatches,
        scores: result.scores,
        auditScoreUpdates: result.auditScoreUpdates,
        pendingProcessed: result.pendingProcessed,
        leaderboards: result.leaderboards,
        hasMore: result.hasMore,
      }));
      if (!result.hasMore) break;
      batchIndex += 1;
    }
    console.log(JSON.stringify({
      type: "lowblock.recent_leaderboards_complete",
      batches: batchIndex + 1,
      totalScores,
      totalLeaderboards,
    }));
  } finally {
    await closeMongo();
  }
}

main().catch((error) => {
  console.error("recent_leaderboard_rebuild_failed", error);
  process.exit(1);
});
