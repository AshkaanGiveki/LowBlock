import { WOMENS_FIXTURE_MONGO_EXCLUSIONS } from "@/lib/football/fixtureEligibility";
import { getSportsApiWsManager, isSportsApiRealtimeEnabled } from "./ws";
import { getDb } from "@/lib/db/mongo";
import { missingArchiveChannels } from "./archiveMerge";

let isStarted = false;
let refreshTimer: NodeJS.Timeout | null = null;
let syncInFlight: Promise<void> | null = null;
const managedChannels = new Set<string>();
const finalReplayAt=new Map<string,number>();
// Keep every currently live fixture ahead of the upcoming lineup watchlist.
// The old 64-row query was applied before prioritisation, so a busy day could
// evict live matches simply because many earlier kickoff rows existed.
// SportsAPI plans enforce a per-connection channel budget. Keeping the
// connection below 50 channels is more reliable than queueing hundreds of
// subscriptions that the provider silently rejects. Rich archives are drained
// through the reserved replay lane below.
const MAX_TRACKED_MATCHES = 10;
// Lineups are usually published about an hour before kickoff. Keep a wider
// lineup watchlist within that focused window without subscribing to the
// entire day's fixture slate.
// Lineup snapshots are published before kickoff and are the most frequently
// missed rich channel. Give them a small lineup-only lane in addition to the
// full score/incidents/stats watchlist while staying below the provider's
// connection budget.
const MAX_LINEUP_TRACKED_MATCHES = 14;
const LIVE_WINDOW_BEFORE_MS = 90 * 60_000;
const LIVE_WINDOW_AFTER_MS = 5 * 60 * 60_000;
const STALE_LIVE_RECOVERY_WINDOW_MS = 7 * 24 * 60 * 60_000;
const SCORE_CHANNEL_QUIET_MS = 3 * 60_000;
const MAX_SCORE_CHANNEL_REPLAYS_PER_SYNC = 4;
const FINAL_RICH_REPLAY_RETRY_MS = 10 * 60_000;

export function isSportsApiBackgroundServiceRunning(): boolean {
  return isStarted;
}

/**
 * Syncs subscriptions to SportsAPI WebSocket channels for all active,
 * upcoming, and recent matches stored in MongoDB.
 *
 * Exclusively uses WebSocket streaming channels. ZERO REST quota is used.
 */
async function performActiveMatchSubscriptionSync(): Promise<void> {
  if (!isSportsApiRealtimeEnabled()) return;
  try {
    const db = await getDb();
    const now = Date.now();
    const fromTime = new Date(now - LIVE_WINDOW_AFTER_MS);
    const toTime = new Date(now + LIVE_WINDOW_BEFORE_MS);

    const matches = await db
      .collection<any>("matches")
      .find({
        provider: "sportsapi",
        duplicateOf: { $exists: false }, rawApiResponse: { $exists: true }, $nor: [{ leagueCode: "TR_SC", "rawApiResponse.league.id": 207 }, ...WOMENS_FIXTURE_MONGO_EXCLUSIONS],
        kickoffAt: { $gte: fromTime, $lte: toTime },
        status: { $in: ["LIVE", "IN_PLAY", "PAUSED", "HALFTIME", "BREAK", "SUSPENDED", "SCHEDULED"] },
      })
      .project({ providerMatchId: 1, status: 1, kickoffAt: 1, homeGoals: 1, awayGoals: 1 })
      .sort({ kickoffAt: 1 })
      .limit(500)
      .toArray();
    // A worker restart or a dropped halftime subscription can leave a match
    // marked LIVE/PAUSED after it has fallen outside the normal five-hour
    // window. Re-admit recent live-like rows so their score channel can emit
    // the final snapshot and finalize the canonical result.
    const staleLive = await db.collection<any>("matches").find({
      provider: "sportsapi",
      duplicateOf: { $exists: false }, rawApiResponse: { $exists: true },
      $nor: [{ leagueCode: "TR_SC", "rawApiResponse.league.id": 207 }, ...WOMENS_FIXTURE_MONGO_EXCLUSIONS],
      kickoffAt: { $gte: new Date(now - STALE_LIVE_RECOVERY_WINDOW_MS), $lt: new Date(now - LIVE_WINDOW_AFTER_MS) },
      $or: [
        { status: { $in: ["LIVE", "IN_PLAY", "PAUSED", "HALFTIME", "BREAK", "SUSPENDED"] } },
        // A pre-fix snapshot could leave a started match as SCHEDULED while
        // already carrying a provider score. Keep it in recovery too.
        { status: "SCHEDULED", $or: [{ homeGoals: { $ne: null } }, { awayGoals: { $ne: null } }] },
      ],
    }).project({ providerMatchId: 1, status: 1, kickoffAt: 1, homeGoals: 1, awayGoals: 1 }).sort({ kickoffAt: -1 }).limit(MAX_TRACKED_MATCHES).toArray();
    const knownIds = new Set(matches.map((match) => String(match.providerMatchId)));
    for (const match of staleLive) if (!knownIds.has(String(match.providerMatchId))) matches.push(match);
    // Prefer genuinely active fixtures and just-started matches over distant kickoff or stale LIVE rows.
    const priority=(m:any)=>{
      const status = String(m.status ?? "").toUpperCase();
      const hasProviderScore = m.homeGoals != null || m.awayGoals != null;
      if (["LIVE", "IN_PLAY", "PAUSED", "HALFTIME", "BREAK", "SUSPENDED"].includes(status) || (status === "SCHEDULED" && hasProviderScore)) return 0;
      const delta=new Date(m.kickoffAt).getTime()-now;
      return delta<=0&&delta>=-150*60000?1:delta>0?2:3;
    };
    matches.sort((a,b)=>priority(a)-priority(b)||Math.abs(new Date(a.kickoffAt).getTime()-now)-Math.abs(new Date(b.kickoffAt).getTime()-now));
    const lineupMatches = matches.slice(0, MAX_LINEUP_TRACKED_MATCHES);
    const trackedMatches = matches.slice(0, MAX_TRACKED_MATCHES);

    if (!isSportsApiRealtimeEnabled()) return;
    const ws = getSportsApiWsManager();

    // Ensure connection is active
    ws.connect();
    ws.subscribeToChannel("live-scores");
    ws.subscribeToChannel("live-scores:football");

    const desired = new Set<string>();
    for (const m of trackedMatches) {
      const matchId = String(m.providerMatchId ?? "");
      if (!matchId) continue;
      desired.add(`match:${matchId}`);
      desired.add(`match:${matchId}:incidents`);
      desired.add(`match:${matchId}:stats`);
      desired.add(`match:${matchId}:lineups`);
      // No odds channels. LowBlock is a points-based prediction game.
    }
    for (const m of lineupMatches) {
      const matchId = String(m.providerMatchId ?? "");
      if (/^\d+$/.test(matchId)) desired.add(`match:${matchId}:lineups`);
    }
    // A finished fixture may have missed its last lineup/statistics snapshot.
    // Use only spare capacity, within the same total fixture/channel bound.
    // Retry missing rich channels once after finalization; no REST requests.
    for(const [channel,at] of finalReplayAt)if(now-at>LIVE_WINDOW_AFTER_MS)finalReplayAt.delete(channel);
    // Reserve a small repair lane even on a busy matchday. Without this,
    // filling the live watchlist to MAX_TRACKED_MATCHES could starve finished
    // fixtures whose rich archive needs replay.
    const spare=Math.max(3,MAX_TRACKED_MATCHES-trackedMatches.length);
    if(spare>0){
      const finals=await db.collection<any>("matches").find({
        provider:"sportsapi",duplicateOf:{$exists:false},rawApiResponse:{$exists:true},
        $nor:[{leagueCode:"TR_SC","rawApiResponse.league.id":207},...WOMENS_FIXTURE_MONGO_EXCLUSIONS],
        // Keep a bounded repair horizon independent of the five-hour live
        // subscription window. A worker outage can be discovered much later;
        // finished matches with a score/incident mismatch must still replay.
        status:"FINISHED",kickoffAt:{$gte:new Date(now-STALE_LIVE_RECOVERY_WINDOW_MS),$lte:new Date(now)}
      }).project({providerMatchId:1,homeGoals:1,awayGoals:1}).sort({kickoffAt:-1}).limit(500).toArray();
      const details=await db.collection<any>("matchDetails").find({provider:"sportsapi",matchId:{$in:finals.map(x=>String(x.providerMatchId))}},{projection:{matchId:1,lineups:1,stats:1}}).toArray();
      const byId=new Map(details.map(x=>[String(x.matchId),x]));
      let selected=0;
      for(const fixture of finals){
        if(selected>=spare)break;
        const id=String(fixture.providerMatchId),missing=missingArchiveChannels(byId.get(id),{home:fixture.homeGoals,away:fixture.awayGoals});
        if(!/^\d+$/.test(id)||!missing.length)continue;
        selected++;
        for(const kind of missing){
          const channel="match:"+id+":"+kind;
          desired.add(channel);
          const lastReplay=finalReplayAt.get(channel)??0;
          if(now-lastReplay>=FINAL_RICH_REPLAY_RETRY_MS){
            finalReplayAt.set(channel,now);
            if(managedChannels.has(channel)){ws.unsubscribeFromChannel(channel);managedChannels.delete(channel)}
          }
        }
      }
    }
    for (const channel of managedChannels) {
      if (!desired.has(channel)) {
        ws.unsubscribeFromChannel(channel);
        managedChannels.delete(channel);
      }
    }
    const socketStatus = ws.getStatus();
    const channelHealth = new Map(socketStatus.channels.map((entry) => [entry.channel, entry]));
    let scoreReplays = 0;
    for (const match of trackedMatches) {
      if (!socketStatus.connected || scoreReplays >= MAX_SCORE_CHANNEL_REPLAYS_PER_SYNC) break;
      // Halftime/break packets are intentionally quiet. Keep replaying the
      // score channel for those matches so a dropped subscription cannot hide
      // the entire second half.
      if (!["LIVE", "IN_PLAY", "PAUSED", "HALFTIME", "BREAK", "SUSPENDED"].includes(String(match.status).toUpperCase())) continue;
      const channel = `match:${match.providerMatchId}`;
      const health = channelHealth.get(channel);
      if (!health || !managedChannels.has(channel)) continue;
      const lastActivityAt = Math.max(health.lastDataAt ?? 0, health.lastRetryAt ?? 0, health.ackAt ?? 0);
      if (now - lastActivityAt < SCORE_CHANNEL_QUIET_MS) continue;
      // Pongs and traffic for other matches can keep the connection healthy
      // while this score subscription has stopped delivering updates.
      ws.unsubscribeFromChannel(channel);
      ws.subscribeToChannel(channel);
      scoreReplays += 1;
      console.info(`[SportsApiBackground] Replayed quiet live score subscription ${channel}`);
    }
    for (const channel of desired) {
      if (!managedChannels.has(channel)) {
        ws.subscribeToChannel(channel);
        managedChannels.add(channel);
      }
    }

  } catch (err) {
    console.error("[SportsApiBackground] Failed to sync match subscriptions from DB:", err);
  }
}

export function syncActiveMatchesSubscriptions(): Promise<void> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = performActiveMatchSubscriptionSync().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

/**
 * Starts the automated SportsAPI WebSocket background synchronization service.
 * Connects the WebSocket, subscribes to active match channels, and sets up
 * periodic refresh loops.
 */
export function startSportsApiBackgroundService(): void {
  // Vercel functions are short-lived and may be instantiated concurrently.
  // A process-local interval/WebSocket here creates one DB subscription scan
  // per warm instance and amplifies Mongo pressure during live matches.
  // Browsers never subscribe to SportsAPI. Only this dedicated worker does.
  if (!isSportsApiRealtimeEnabled()) {
    return;
  }
  if (process.env.VERCEL === "1") return;
  if (isStarted) return;
  isStarted = true;

  console.log("[SportsApiBackground] Starting automated background sync service (pure WebSocket)...");

  const ws = getSportsApiWsManager();

  // 1. Connect WebSocket
  ws.connect();
  ws.subscribeToChannel("live-scores");
  ws.subscribeToChannel("live-scores:football");

  // 2. Discover and subscribe to all active/today matches in DB
  syncActiveMatchesSubscriptions().catch((err) =>
    console.error("[SportsApiBackground] Initial syncActiveMatchesSubscriptions failed:", err),
  );

  // 3. Periodic refresh of active match subscriptions every 60 seconds
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    syncActiveMatchesSubscriptions().catch((err) =>
      console.error("[SportsApiBackground] syncSubscriptions error:", err),
    );
  }, 60_000);
  refreshTimer.unref?.();
}

/**
 * Safe initializer helper that guarantees the background service is running.
 */
export function ensureSportsApiBackgroundService(): void {
  if (!isStarted) {
    startSportsApiBackgroundService();
  }
}

/**
 * Disconnect immediately on lease loss; keep listeners so the same worker
 * can safely reconnect if it later regains ownership.
 */
export function stopSportsApiBackgroundService(): void {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = null;
  const ws = getSportsApiWsManager();
  for (const channel of managedChannels) ws.unsubscribeFromChannel(channel);
  managedChannels.clear();
  finalReplayAt.clear();
  ws.unsubscribeFromChannel("live-scores");
  ws.unsubscribeFromChannel("live-scores:football");
  ws.disconnect();
  isStarted = false;
}
