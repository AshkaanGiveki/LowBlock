// Synthetic fixtures only. Refuse every database except the disposable loopback CI database.
import { MongoClient } from "mongodb";
const uri = process.env.MONGODB_URI ?? "";
const parsed = new URL(uri);
if (parsed.protocol !== "mongodb:" || parsed.hostname !== "127.0.0.1" || parsed.pathname !== "/lowblock_intelligence_ci" || parsed.username || parsed.password) {
  throw new Error("Intelligence CI seeding requires the isolated local CI database");
}
async function main() {
  const client = new MongoClient(uri);
  await client.connect();
  try {
    const db = client.db();
    const now = new Date();
    const fixtureId = "9876543210";
    const homeTeam = { id: 912345, name: "CI Home", faName: "CI Home", logoUrl: null };
    const awayTeam = { id: 912346, name: "CI Away", faName: "CI Away", logoUrl: null };
    const match = { provider: "sportsapi", providerMatchId: fixtureId, leagueCode: "GB1", seasonStartYear: now.getUTCFullYear(), matchday: 1, kickoffAt: new Date(now.getTime() - 20 * 60000), status: "LIVE", homeGoals: 1, awayGoals: 0, elapsed: 20, homeTeam, awayTeam, rawApiResponse: { syntheticCI: true }, createdAt: now, updatedAt: now };
    await db.collection("matches").createIndex({ provider: 1, providerMatchId: 1 }, { unique: true });
    await db.collection("matches").createIndex({ provider: 1, kickoffAt: 1 });
    await db.collection("matches").updateOne({ provider: "sportsapi", providerMatchId: fixtureId }, { $set: match }, { upsert: true });
    await db.collection("matchDetails").updateOne({ matchId: fixtureId, provider: "sportsapi" }, { $set: { matchId: fixtureId, provider: "sportsapi", score: { home: 1, away: 0, status: "LIVE", elapsed: 20 }, incidents: [{ id: "synthetic-goal", type: "goal", time: 12, isHome: true, playerName: "CI Player" }], stats: [{ groupName: "General", items: [{ name: "Possession", home: "55%", away: "45%" }] }], lineups: { confirmed: true, home: { formation: "4-3-3", players: [{ id: 1, name: "CI Home Player" }], substitutes: [] }, away: { formation: "4-4-2", players: [{ id: 2, name: "CI Away Player" }], substitutes: [] } }, updatedAt: now } }, { upsert: true });
    await db.collection<any>("footballMatchIntelligence").updateOne({ _id: "sportsapi:" + fixtureId }, { $set: { provider: "sportsapi", matchId: fixtureId, local: { coverage: "partial-imported-fixtures", form: { home: [{ fixtureId: "synthetic-past", date: new Date(now.getTime() - 86400000).toISOString(), opponent: "CI Opponent", venue: "home", goalsFor: 2, goalsAgainst: 1, result: "W" }], away: [] }, h2h: [] }, standingsVerified: false, localUpdatedAt: now } }, { upsert: true });
    console.log("Seeded isolated synthetic match " + fixtureId);
  } finally { await client.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
