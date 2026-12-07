import assert from "node:assert/strict";
import { getDb, closeMongo } from "../lib/db/mongo";
import { SportsApiFootballProvider } from "../lib/football/sportsapi/provider";
import { normalizeSportsApiMatch } from "../lib/football/sportsapi/normalizer";
async function main() {
  const db = await getDb();
  if (!db.databaseName.endsWith("_ci")) throw new Error("Requires isolated CI database");
  const raw = { id: 9876543299, startTimestamp: Math.floor(Date.now() / 1000) - 86400,
    tournament: { uniqueTournament: { id: 17 } }, season: { year: "26/27", id: 1 },
    homeTeam: { id: 777001, name: "Fixture regression home" }, awayTeam: { id: 777002, name: "Fixture regression away" },
    status: { type: "inprogress", code: 7 }, homeScore: { current: 1 }, awayScore: { current: 1 } };
  const provider = new SportsApiFootballProvider();
  const match = normalizeSportsApiMatch(raw)!;
  const base = Date.now() - 10000;
  await provider.saveMatches(db, [match], new Date(base));
  await provider.saveMatches(db, [{ ...match, status: "FINISHED", homeGoals: 2, awayGoals: 1 }], new Date(base + 2000));
  await provider.saveMatches(db, [match], new Date(base + 1000));
  await provider.saveMatches(db, [{ ...match, status: "FINISHED", homeGoals: 1 }], new Date(base + 1000));
  let stored = await db.collection<any>("matches").findOne({ providerMatchId: match.providerMatchId });
  assert.equal(stored.status, "FINISHED"); assert.equal(stored.homeGoals, 2); assert.equal(stored.resultSource, "rest");
  await provider.saveMatches(db, [match], new Date(base + 3000));
  stored = await db.collection<any>("matches").findOne({ providerMatchId: match.providerMatchId });
  assert.equal(stored.status, "FINISHED"); assert.equal(stored.homeGoals, 2);
  await provider.saveMatches(db, [{ ...match, status: "FINISHED", homeGoals: 0 }], new Date(base + 4000));
  stored = await db.collection<any>("matches").findOne({ providerMatchId: match.providerMatchId });
  assert.equal(stored.homeGoals, 0); assert.equal(stored.resultFingerprint, '["FINISHED",0,1]');
  const queue = await db.collection<any>("liveFinishedScoringQueue").findOne({ _id: match.providerMatchId });
  assert.equal(queue.revision, stored.resultFingerprint);
  console.log("Real MongoDB REST import, stale replay, correction and outbox checks passed");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(closeMongo);
