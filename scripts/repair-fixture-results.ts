import { getDb, closeMongo } from "../lib/db/mongo";
import { fetchSportsApi } from "../lib/football/sportsapi/rest";
import { normalizeSportsApiMatch } from "../lib/football/sportsapi/normalizer";
import { SportsApiFootballProvider } from "../lib/football/sportsapi/provider";
import { runLeaderboardEngine } from "../lib/scoring/scoreEngine";
import { flushFinishedMatchScoring } from "../lib/football/sportsapi/scoringBatch";
import { getH2HWeek, refreshActiveH2HResults } from "../lib/domain/h2h";
async function main() {
  const db = await getDb();
  const now = new Date();
  const query = { provider: "sportsapi", duplicateOf: { $exists: false },
    kickoffAt: { $gte: new Date(now.getTime() - 14 * 86400000), $lt: new Date(now.getTime() - 4 * 3600000) },
    status: { $nin: ["FINISHED", "VOID", "CANCELLED", "POSTPONED"] }, rawApiResponse: { $exists: true },
  };
  const records = await db.collection<any>("matches").find(query).toArray();
  const groups = new Map<string, any[]>();
  for (const row of records) {
    const t = row.rawApiResponse?.tournament?.uniqueTournament?.id, s = row.rawApiResponse?.season?.id;
    const key = t && s ? `/api/tournament/${t}/season/${s}/events/last/0` : `/api/match/${row.providerMatchId}`;
    groups.set(key, [...groups.get(key) ?? [], row]);
  }
  await db.collection("fixtureIntegrityRepairs").insertOne({ createdAt: now, reason: "REST-authority-20261207", before: records });
  const provider = new SportsApiFootballProvider();
  const verifiedIds = new Set<string>();
  let requests = 0;
  const importResponse = async (path: string) => {
    const observedAt = new Date();
    const response: any = await fetchSportsApi(path); requests++;
    if (response.success === false || response.error) return [];
    const event = response.match ?? response.event ?? response.data?.event ?? response.data?.match;
    const events = response.events ?? response.data?.events ?? (event ? [event] : []);
    if (!Array.isArray(events)) return [];
    const normalized = events.map(normalizeSportsApiMatch).filter((x): x is NonNullable<typeof x> => x !== null);
    await provider.saveMatches(db, normalized, observedAt);
    for (const match of normalized) if (match.status === "FINISHED") verifiedIds.add(match.providerMatchId);
    return normalized;
  };
  for (const [path, rows] of groups) {
    if (requests >= 16) break;
    const normalized = await importResponse(path);
    for (const row of rows) if (!normalized.some(x => x.providerMatchId === row.providerMatchId) && requests < 16)
      await importResponse(`/api/match/${row.providerMatchId}`);
  }
  const scoring = await runLeaderboardEngine({ matchIds: [...verifiedIds], recentOnly: true });
  await flushFinishedMatchScoring();
  for (const offset of [0, -1]) await refreshActiveH2HResults(db, getH2HWeek(new Date(), offset).key);
  const repaired = await db.collection<any>("matches").find({ _id: { $in: records.map(x => x._id) } }).project({ providerMatchId: 1, status: 1, homeGoals: 1, awayGoals: 1, resultSource: 1, "homeTeam.name": 1, "awayTeam.name": 1 }).toArray();
  const remaining = await db.collection("matches").countDocuments(query);
  console.log("REST_REPAIR=" + JSON.stringify({ originallyUnfinished: records.length, requests, repaired, remaining, scoring }));
  if (remaining) throw new Error(`REST verification still pending for ${remaining} old fixtures`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(closeMongo);
