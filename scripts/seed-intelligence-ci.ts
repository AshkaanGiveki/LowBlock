// Synthetic fixtures only. Refuse every database except the disposable loopback CI database.
import { MongoClient } from "mongodb";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { matchPublicPath } from "../lib/football/publicMatch";
import path from "node:path";
import { appDateKey, appLocalDateTimeToUtc, appMatchesPageBounds } from "../lib/football/scheduleWindow";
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
    const match = { provider: "sportsapi", providerMatchId: fixtureId, publicMatchId: 10001, leagueCode: "GB1", seasonStartYear: now.getUTCFullYear(), matchday: 1, kickoffAt: new Date(now.getTime() - 20 * 60000), status: "LIVE", homeGoals: 1, awayGoals: 0, elapsed: 32, providerMinute: 32, homeTeam, awayTeam, rawApiResponse: { syntheticCI: true }, createdAt: now, updatedAt: now };
    await db.collection("matches").createIndex({ provider: 1, providerMatchId: 1 }, { unique: true });
    await db.collection("matches").createIndex({ provider: 1, kickoffAt: 1 });
    await db.collection("matches").updateOne({ provider: "sportsapi", providerMatchId: fixtureId }, { $set: match }, { upsert: true });
    await db.collection("matchDetails").updateOne({ matchId: fixtureId, provider: "sportsapi" }, { $set: { matchId: fixtureId, provider: "sportsapi", score: { home: 1, away: 0, status: "LIVE", elapsed: 32, providerMinute: 32, websocketMinute: 32 }, incidents: [{ id: "synthetic-goal", type: "goal", time: 12, isHome: true, playerName: "CI Player" }], stats: [{ groupName: "General", items: [{ name: "Possession", home: "55%", away: "45%" }] }], lineups: { confirmed: true, home: { formation: "4-3-3", players: [{ id: 1, name: "CI Home Player" }], substitutes: [] }, away: { formation: "4-4-2", players: [{ id: 2, name: "CI Away Player" }], substitutes: [] } }, updatedAt: now } }, { upsert: true });
    await db.collection<any>("footballMatchIntelligence").updateOne({ _id: "sportsapi:" + fixtureId }, { $set: { provider: "sportsapi", matchId: fixtureId, local: { coverage: "partial-imported-fixtures", form: { home: [{ fixtureId: "synthetic-past", date: new Date(now.getTime() - 86400000).toISOString(), opponent: "CI Opponent", venue: "home", goalsFor: 2, goalsAgainst: 1, result: "W" }], away: [] }, h2h: [] }, standingsVerified: false, localUpdatedAt: now } }, { upsert: true });
    const bounds=appMatchesPageBounds(now);
    const today=appLocalDateTimeToUtc(appDateKey(now));
    for(const [id,kickoff,status] of [
      ["9876543211",bounds.start,"FINISHED"],
      ["9876543212",new Date(bounds.start.getTime()-1),"FINISHED"],
      ["9876543213",new Date(bounds.end.getTime()-1),"SCHEDULED"],
      ["9876543214",bounds.end,"SCHEDULED"],
      ["9876543215",new Date(today.getTime()+60_000),"FINISHED"],
    ] as const){
      await db.collection("matches").updateOne({provider:"sportsapi",providerMatchId:id},{$set:{...match,providerMatchId:id,publicMatchId:10001 + Number(id) - Number(fixtureId),kickoffAt:kickoff,status,homeGoals:status==="FINISHED"?2:null,awayGoals:status==="FINISHED"?1:null}},{upsert:true});
    }
    const archived=await db.collection("matchDetails").findOne({matchId:fixtureId,provider:"sportsapi"});
    if(!archived)throw Error("Missing isolated detail seed");
    const {_id,...archiveFields}=archived;
    await db.collection("matchDetails").updateOne({matchId:"9876543211",provider:"sportsapi"},{$set:{...archiveFields,matchId:"9876543211",score:{home:2,away:1,status:"FINISHED",elapsed:90},updatedAt:new Date(now.getTime()-86400000)}},{upsert:true});
    // Actual decodable local raster used by browser QA; no remote fetch.
    const dir=process.env.LOWBLOCK_PLAYER_PORTRAIT_DIR||path.join(process.cwd(),"assets","team-logos","player-portraits");
    await mkdir(dir,{recursive:true});
    const portrait=Buffer.from("UklGRkQAAABXRUJQVlA4IDgAAADwAgCdASogACAAPm00lkekIyIhKAgAgA2JZQAAPjFjAAD+7c7f73LRJH//8gx/oa/wV3k8FCwAAA==","base64");
    await writeFile(path.join(dir,"1.webp"),portrait);
    await writeFile(path.join(dir,"2.webp"),portrait);
    if (process.env.GITHUB_ENV) await appendFile(process.env.GITHUB_ENV, `LOWBLOCK_CI_MATCH_PATH=${matchPublicPath(match)}\n`);
    console.log("Seeded isolated synthetic match, date boundaries and local portraits", matchPublicPath(match));
  } finally { await client.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
