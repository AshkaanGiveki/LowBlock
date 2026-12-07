import { WOMENS_FIXTURE_MONGO_EXCLUSIONS } from "@/lib/football/fixtureEligibility";
import { getSportsApiWsManager, isSportsApiRealtimeEnabled } from "./ws";
import { getDb } from "@/lib/db/mongo";
import { detailRecoveryNeeds } from "./detailIntegrity";

let isStarted = false;
let refreshTimer: NodeJS.Timeout | null = null;
let syncInFlight: Promise<void> | null = null;
const managedChannels = new Set<string>();
export function isSportsApiBackgroundServiceRunning() { return isStarted; }

async function performActiveMatchSubscriptionSync() {
  if (!isSportsApiRealtimeEnabled()) return;
  const db = await getDb();
  const now = Date.now();
  const common = { provider: "sportsapi", duplicateOf: { $exists: false }, rawApiResponse: { $exists: true },
    $nor: [{ leagueCode: "TR_SC", "rawApiResponse.league.id": 207 }, ...WOMENS_FIXTURE_MONGO_EXCLUSIONS] };
  const rows = await db.collection<any>("matches").find({ ...common,
    kickoffAt: { $lte: new Date(now + 90 * 60000) },
    $or: [{ status: { $in: ["LIVE", "IN_PLAY", "PAUSED", "HALFTIME", "BREAK", "SUSPENDED"] } },
      { status: "SCHEDULED", kickoffAt: { $gte: new Date(now - 6 * 3600000) } }],
  }).project({ providerMatchId: 1, kickoffAt: 1, status: 1 }).sort({ kickoffAt: 1 }).toArray();
  const ws = getSportsApiWsManager();
  if (!isSportsApiRealtimeEnabled()) return;
  ws.connect(); ws.subscribeToChannel("live-scores"); ws.subscribeToChannel("live-scores:football");
  const desired = new Map<string, boolean>();
  // Every started fixture retains all channels through halftime and socket
  // reconnections. Future lineup previews cannot evict live subscriptions.
  for (const match of rows.filter(m => new Date(m.kickoffAt).getTime() <= now + 10 * 60000)) {
    for (const suffix of ["", ":incidents", ":stats", ":lineups"]) desired.set(`match:${match.providerMatchId}${suffix}`, true);
  }
  for (const match of rows.filter(m => new Date(m.kickoffAt).getTime() > now + 10 * 60000).slice(0, 160))
    desired.set(`match:${match.providerMatchId}:lineups`, false);
  // Continue rich channels across the REST final transition until their final
  // snapshots are complete. Older gaps are handled by the durable queue.
  const finals = await db.collection<any>("matches").find({ ...common, status: "FINISHED",
    kickoffAt: { $gte: new Date(now - 6 * 3600000), $lte: new Date(now) },
  }).project({ providerMatchId: 1, homeGoals: 1, awayGoals: 1, status: 1 }).toArray();
  const details = finals.length ? await db.collection<any>("matchDetails").find({ provider: "sportsapi", matchId: { $in: finals.map(m => m.providerMatchId) } },
    { projection: { matchId: 1, incidents: 1, stats: 1, lineups: 1, channelArchive: 1 } }).toArray() : [];
  const byId = new Map(details.map(d => [d.matchId, d]));
  for (const match of finals) for (const kind of detailRecoveryNeeds(match, byId.get(match.providerMatchId))) desired.set(`match:${match.providerMatchId}:${kind}`, true);
  for (const channel of managedChannels) if (!desired.has(channel)) { ws.unsubscribeFromChannel(channel); managedChannels.delete(channel); }
  for (const [channel, live] of desired) {
    // Assert intent even if a temporary recovery subscription already exists.
    ws.subscribeToChannel(channel); ws.setChannelLive(channel, live); managedChannels.add(channel);
  }
  ws.checkChannelHealth();
}
export function syncActiveMatchesSubscriptions(): Promise<void> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = performActiveMatchSubscriptionSync().catch(error => console.error("[SportsApiBackground] Subscription sync failed", error)).finally(() => { syncInFlight = null; });
  return syncInFlight;
}
export function startSportsApiBackgroundService() {
  if (!isSportsApiRealtimeEnabled() || process.env.VERCEL === "1" || isStarted) return;
  isStarted = true;
  void syncActiveMatchesSubscriptions();
  refreshTimer = setInterval(() => { void syncActiveMatchesSubscriptions(); }, 30_000); refreshTimer.unref?.();
}
export function ensureSportsApiBackgroundService() { if (!isStarted) startSportsApiBackgroundService(); }
export function stopSportsApiBackgroundService() {
  if (refreshTimer) clearInterval(refreshTimer); refreshTimer = null;
  const ws = getSportsApiWsManager();
  for (const channel of managedChannels) ws.unsubscribeFromChannel(channel);
  managedChannels.clear(); ws.unsubscribeFromChannel("live-scores"); ws.unsubscribeFromChannel("live-scores:football"); ws.disconnect(); isStarted = false;
}
