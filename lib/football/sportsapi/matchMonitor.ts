import { matchElapsed, readSportsApiMinute, sportsApiPeriod } from "./minute";
import { getSportsApiWsManager, isSportsApiRealtimeEnabled } from "./ws";
import { getDb } from "@/lib/db/mongo";
import { writeCachedLiveMatch } from "@/lib/football/intelligence/liveCache";
import { expandLiveDelta, canonicalLiveStatus, scoreNumber, normalizeStats, normalizeLineups, preserveFinalScore } from "./normalizeLive";
import { mergeArchivedLineups,mergeArchivedStats,mergeArchivedIncidents } from "./archiveMerge";

export type LiveMatchScore = {
  home: number | null;
  away: number | null;
  penalties?: { home: number | null; away: number | null };
  period1?: { home: number | null; away: number | null };
  period2?: { home: number | null; away: number | null };
  status: string;
  elapsed: number | null;
  statusDescription?: string;
  providerMinute?: number | null;
  clockPeriod?: string;
};

export type LiveIncident = {
  id: string;
  type: "goal" | "card" | "substitution" | "period" | "var" | "injury_time" | "other";
  time: number;
  addedTime?: number | null;
  isHome?: boolean;
  playerName?: string;
  playerInName?: string;
  playerOutName?: string;
  assistName?: string | null;
  cardType?: "yellow" | "red" | "yellow_red";
  score?: { home: number; away: number };
  detail?: string;
  raw?: Record<string, unknown>;
  isPenaltyShootout?: boolean;
};

export type LiveStatItem = {
  name: string;
  home: string | number;
  away: string | number;
  homeValue?: number;
  awayValue?: number;
  raw?: Record<string, unknown>;
};

export type LiveStatGroup = {
  groupName: string;
  items: LiveStatItem[];
};

export type LiveLineupPlayer = {
  id: number;
  name: string;
  shortName?: string;
  number?: string | number;
  position?: string;
  substitute?: boolean;
};

type LiveTeamLineup = {
  formation?: string;
  managerName?: string;
  players: LiveLineupPlayer[];
  substitutes: LiveLineupPlayer[];
};

export type LiveLineups = {
  confirmed: boolean;
  home: LiveTeamLineup;
  away: LiveTeamLineup;
};

export type LiveOddsChoice = {
  name: string;
  value: string;
  fractionalValue?: string;
  change?: number;
};

export type LiveOddsMarket = {
  name: string;
  choices: LiveOddsChoice[];
};

export type LiveMatchSnapshot = {
  matchId: string;
  score: LiveMatchScore;
  incidents: LiveIncident[];
  stats: LiveStatGroup[];
  lineups: LiveLineups | null;
  odds: LiveOddsMarket[];
  rawProviderPayload?: Record<string, unknown>;
  lastUpdateAt: number;
};

type StateListener = (snapshot: LiveMatchSnapshot) => void;
type ArchiveChannel = "lineups"|"stats"|"incidents";
type PendingArchive = {raw:unknown;receivedAt:Date;fullSnapshot:boolean;value:LiveLineups|LiveStatGroup[]|LiveIncident[]};

/** SportsAPI live updates use flattened delta keys such as
 * `homeScore.current` and `status.code`. Rebuild the nested shape before
 * applying them so deltas are never silently discarded. */
const expandProviderDelta = expandLiveDelta;

function providerEventId(event: any): string {
  return String(
    event?.id ??
      event?.eventId ??
      event?.matchId ??
      event?.fixtureId ??
      event?.event?.id ??
      event?.event?.eventId ??
      event?.match?.id ??
      "",
  );
}

const providerScoreValue = scoreNumber;

function providerPenaltyValue(value: any, fallback: number | null): number | null {
  if (!value || typeof value !== "object") return fallback;
  const penalty = value.penalties ?? value.penaltyShootout ?? value.shootout;
  return typeof penalty === "number" ? penalty : fallback;
}

function isPenaltyShootoutIncident(incident: any): boolean {
  const text = [
    incident?.incidentType,
    incident?.incidentClass,
    incident?.description,
    incident?.text,
    incident?.period,
  ].filter(Boolean).join(" ").toLowerCase();
  return Boolean(
    incident?.isPenaltyShootout ||
    incident?.penaltyShootout ||
    text.includes("penalty shootout") ||
    text.includes("penaltyshootout") ||
    text.includes("shootout") ||
    (Number(incident?.time) === 0 && text.includes("penalty")),
  );
}

function applyProviderMinute(score: LiveMatchScore, event: any, previousStatus: string, nextStatus: string | null) {
  const minute = readSportsApiMinute(event);
  const period = sportsApiPeriod(event);
  if (score.status === "LIVE") {
    if (previousStatus !== "LIVE" || (period && score.clockPeriod && period !== score.clockPeriod)) score.providerMinute = null;
    if (minute !== null) score.providerMinute = minute;
    score.elapsed = score.providerMinute ?? null;
  } else if (nextStatus || score.status !== "SCHEDULED") {
    score.providerMinute = null;
    if (score.status === "SCHEDULED") score.elapsed = null;
    else if (minute !== null) score.elapsed = minute;
  } else if (minute !== null) {
    // A score delta can arrive before the full status snapshot after restart.
    score.providerMinute = minute;
  }
  score.clockPeriod = period ?? (previousStatus === score.status ? score.clockPeriod : undefined);
}

function personName(value: any): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object") return null;
  return value.name || value.shortName || value.player?.name || value.player?.shortName || null;
}

function extractAssistName(incident: any): string | null {
  if (!incident || typeof incident !== "object") return null;
  return personName(
    incident.assist1 ??
      incident.assist2 ??
      incident.assist ??
      incident.assistant ??
      incident.assistPlayer ??
      incident.playerAssist ??
      incident.incident?.assist1 ??
      incident.incident?.assist,
  );
}

function collectRawIncidents(value: any, result: any[] = []): any[] {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (item && typeof item === "object" && (item.incidentType || item.player || item.assist1 || item.assist)) result.push(item);
      collectRawIncidents(item, result);
    }
  } else if (value && typeof value === "object") {
    for (const nested of Object.values(value)) collectRawIncidents(nested, result);
  }
  return result;
}

function reconcileScoreFromIncidents(snapshot: LiveMatchSnapshot, incidents: LiveIncident[]) {
  const withScore = incidents
    .filter((incident) => incident.score && !incident.isPenaltyShootout)
    .sort((a, b) => a.time - b.time);
  const latestScore = withScore.at(-1)?.score;
  if (latestScore && snapshot.score.status !== "FINISHED") {
    snapshot.score.home = latestScore.home;
    snapshot.score.away = latestScore.away;
  }

  const periodDetails = incidents
    .filter((incident) => incident.type === "period")
    .map((incident) => String(incident.detail || "").toLowerCase());
  const latest=periodDetails.at(-1)??"";
  if (/^(ht|halftime|half time)$/.test(latest) && snapshot.score.status !== "FINISHED") {
    snapshot.score.status = "HALFTIME";
    snapshot.score.elapsed = 45;
  }
  if (/^(aet|ap|after extra time|after penalties|ended)$/.test(latest) || /^(ft|full time)$/.test(latest)) {
    snapshot.score.status = "FINISHED";
    const finalIncident = incidents.filter(incident => incident.type === "period" && /\b(ft|aet|ap)\b|full time|ended/i.test(String(incident.detail ?? ""))).at(-1);
    if (finalIncident && Number.isFinite(finalIncident.time) && finalIncident.time > 0) snapshot.score.elapsed = finalIncident.time;
  }
}

class MatchMonitorService {
  private snapshots = new Map<string, LiveMatchSnapshot>();
  private pendingArchive = new Map<string,Map<ArchiveChannel,PendingArchive>>();
  private pendingScore = new Map<string,object>();

  private markArchive(id:string,kind:ArchiveChannel,raw:unknown,value:PendingArchive["value"],fullSnapshot=false){
    let pending=this.pendingArchive.get(id);
    if(!pending){pending=new Map();this.pendingArchive.set(id,pending)}
    pending.set(kind,{raw,receivedAt:new Date(),fullSnapshot:fullSnapshot||pending.get(kind)?.fullSnapshot===true,value:structuredClone(value)});
  }
  private confirmedStatus = new Set<string>();
  private listeners = new Map<string, Set<StateListener>>();
  private initialized = false;

  private ensureInitialized() {
    if (this.initialized) return;
    if (!isSportsApiRealtimeEnabled()) return;
    this.initialized = true;

    const ws = getSportsApiWsManager();
    ws.connect();

    ws.addListener((channel: string, payload: any) => {
      this.handleWsMessage(channel, payload);
    });
  }

  public startIngestion(): void {
    this.ensureInitialized();
  }

  public getSnapshot(matchId: string): LiveMatchSnapshot {
    this.ensureInitialized();
    let snapshot = this.snapshots.get(matchId);
    if (!snapshot) {
      snapshot = {
        matchId,
        score: {
          home: null,
          away: null,
          status: "SCHEDULED",
          elapsed: null,
        },
        incidents: [],
        stats: [],
        lineups: null,
        odds: [],
        rawProviderPayload: {},
        lastUpdateAt: Date.now(),
      };
      this.snapshots.set(matchId, snapshot);
      this.pruneOldSnapshots();
      // The background worker alone manages bounded subscriptions.
      // Receiving a global score event must not add subscriptions forever.
    }
    return snapshot;
  }

  /**
   * The global worker is long-lived. Evict dormant cached snapshots rather
   * than retaining every historical fixture and its raw WS payload forever.
   * Never evict a subscribed match or a write waiting to be persisted.
   */
  private pruneOldSnapshots() {
    if (this.snapshots.size <= 256) return;
    const active = new Set(getSportsApiWsManager().getStatus().activeSubscriptions);
    for (const [id] of this.snapshots) {
      if (this.snapshots.size <= 192) break;
      if (active.has(`match:${id}`) || this.listeners.has(id) ||
          this.persistInFlight.has(id) || this.persistTimers.has(id) || this.pendingArchive.has(id) || this.pendingScore.has(id)) continue;
      this.snapshots.delete(id);
      this.lastDbSync.delete(id);
      this.scoredFinishedMatches.delete(id);
      this.confirmedStatus.delete(id);
    }
  }

  /** Bounded worker-health counters; no personal data or raw match payloads. */
  public getMetrics() {
    return {
      trackedSnapshots: this.snapshots.size,
      activeListeners: [...this.listeners.values()].reduce((total, set) => total + set.size, 0),
      pendingWrites: this.persistTimers.size,
      inFlightWrites: this.persistInFlight.size,
    };
  }

  public updateFromSnapshot(snapshot: LiveMatchSnapshot): void {
    this.ensureInitialized();
    this.snapshots.set(snapshot.matchId, snapshot);
    this.broadcast(snapshot.matchId, snapshot);
  }

  public async loadSnapshotFromDb(matchId: string): Promise<LiveMatchSnapshot> {
    this.ensureInitialized();
    let snapshot = this.snapshots.get(matchId);
    if (!snapshot) {
      snapshot = {
        matchId,
        score: {
          home: null,
          away: null,
          status: "SCHEDULED",
          elapsed: null,
        },
        incidents: [],
        stats: [],
        lineups: null,
        odds: [],
        rawProviderPayload: {},
        lastUpdateAt: Date.now(),
      };
      this.snapshots.set(matchId, snapshot);
    }

    const scoreBeforeLoad = JSON.stringify(snapshot.score);
    try {
      const db = await getDb();
      const existing = await db.collection<any>("matchDetails").findOne({ matchId, provider: "sportsapi" });
      if (existing) {
        if (existing.score) {
          snapshot.score = { ...snapshot.score, ...existing.score };
          if (snapshot.score.status === "LIVE") snapshot.score.elapsed = snapshot.score.providerMinute ?? null;
        }
        if (existing.incidents && existing.incidents.length > 0) {
          const rawIncidents = collectRawIncidents(existing.rawProviderPayload?.incidents);
          const rawById = new Map(rawIncidents.map((incident) => [String(incident.id), incident]));
          snapshot.incidents = existing.incidents.map((incident: LiveIncident) => {
            const rawIncident = rawById.get(String(incident.id));
            return {
            ...incident,
            assistName: incident.assistName || extractAssistName(rawIncident),
            isPenaltyShootout: incident.isPenaltyShootout || isPenaltyShootoutIncident(rawIncident),
            };
          });
          reconcileScoreFromIncidents(snapshot, snapshot.incidents);
        }
        if (existing.stats && existing.stats.length > 0) snapshot.stats = existing.stats;
        if (existing.lineups) snapshot.lineups = existing.lineups;
        if (existing.odds && existing.odds.length > 0) snapshot.odds = existing.odds;
        if (existing.rawProviderPayload) snapshot.rawProviderPayload = existing.rawProviderPayload;
        if (existing.updatedAt) snapshot.lastUpdateAt = new Date(existing.updatedAt).getTime();
      }

      // The details document may already contain lineups/stats/incidents while
      // the score fields are still empty. Always merge the canonical match
      // row as a score fallback instead of requiring one document or the other.
      const matchRecord = await db.collection<any>("matches").findOne({
        provider: "sportsapi",
        providerMatchId: matchId,
      });
      if (matchRecord) {
        snapshot.score.home ??= matchRecord.homeGoals ?? null;
        snapshot.score.away ??= matchRecord.awayGoals ?? null;
        if (snapshot.score.status === "SCHEDULED") {
          snapshot.score.status = matchRecord.status || "SCHEDULED";
        }
        if (snapshot.score.status === "LIVE") {
          snapshot.score.providerMinute = matchElapsed(matchRecord, snapshot.score);
          snapshot.score.elapsed = snapshot.score.providerMinute;
          snapshot.score.clockPeriod ??= sportsApiPeriod(matchRecord.rawApiResponse ?? {});
        } else {
          snapshot.score.elapsed ??= matchElapsed(matchRecord);
        }
      }
    } catch (err) {
      console.error("[MatchMonitor] Error loading snapshot from DB:", err);
    }

    if (JSON.stringify(snapshot.score) !== scoreBeforeLoad) {
      await this.persistMatchState(matchId, snapshot);
    }

    return snapshot;
  }

  public subscribeToMatch(matchId: string, listener: StateListener): () => void {
    this.ensureInitialized();
    if (!this.listeners.has(matchId)) {
      this.listeners.set(matchId, new Set());
    }
    this.listeners.get(matchId)!.add(listener);

    // Ensure channels are subscribed
    this.subscribeMatchChannels(matchId);

    // Immediately send current snapshot
    listener(this.getSnapshot(matchId));

    return () => {
      const set = this.listeners.get(matchId);
      if (set) {
        set.delete(listener);
        if (set.size === 0) {
          this.listeners.delete(matchId);
        }
      }
    };
  }

  public subscribeMatchChannels(matchId: string) {
    if (!isSportsApiRealtimeEnabled()) return;
    const ws = getSportsApiWsManager();
    ws.subscribeToChannel(`match:${matchId}`);
    ws.subscribeToChannel(`match:${matchId}:incidents`);
    ws.subscribeToChannel(`match:${matchId}:stats`);
    ws.subscribeToChannel(`match:${matchId}:lineups`);
  }

  public handleWsMessage(channel: string, payload: any) {
    const recovery = payload?.__lowblockRecovery === true;
    if (!payload || (!isSportsApiRealtimeEnabled() && !recovery) || payload.error || ["error","welcome","subscribed","unsubscribed","pong"].includes(payload.type)) return;
    const data = expandProviderDelta(payload?.data || payload);
    if (!data || data.error || data.data?.error) return;

    // Handle global live-scores feed
    if (channel === "live-scores" || channel === "live-scores:football") {
      this.handleLiveScoresMessage(data);
      return;
    }

    // Check if channel belongs to a match
    const matchMatch = channel.match(/^match:(\d+)(?::(incidents|stats|lineups|odds))?$/);
    if (!matchMatch) return;

    const matchId = matchMatch[1];
    const declaredId = data.eventId ?? data.matchId ?? data.event?.id ?? data.match?.id;
    if (declaredId != null && String(declaredId) !== matchId) return;
    if (process.env.NODE_ENV !== "test" && !recovery && !getSportsApiWsManager().getStatus().activeSubscriptions.includes(channel)) return;
    const subType = matchMatch[2]; // undefined (score/match), incidents, stats, lineups, odds

    const snapshot = this.getSnapshot(matchId);
    snapshot.rawProviderPayload ||= {};
    snapshot.lastUpdateAt = Date.now();
    if (!subType) snapshot.rawProviderPayload.score = payload;

    if (!subType) {
      // Main match update (score, status, time)
      const ev = data.event || data.match || data.data?.event || data.data?.match || data;
      const previousStatus = snapshot.score.status;
      const nextStatus = canonicalLiveStatus(ev);
      if (preserveFinalScore(snapshot.score,nextStatus)) return;
      if (nextStatus) {
        this.confirmedStatus.add(matchId);
        snapshot.score.status = nextStatus;
        snapshot.score.statusDescription = ev.status?.description ?? ev.statusDescription;
      }
      if (ev.homeScore !== undefined) {
        snapshot.score.home = providerScoreValue(ev.homeScore, snapshot.score.home);
        snapshot.score.penalties = {
          home: providerPenaltyValue(ev.homeScore, snapshot.score.penalties?.home ?? null),
          away: providerPenaltyValue(ev.awayScore, snapshot.score.penalties?.away ?? null),
        };
        snapshot.score.period1 = {
          home: ev.homeScore.period1 ?? snapshot.score.period1?.home ?? null,
          away: ev.awayScore?.period1 ?? snapshot.score.period1?.away ?? null,
        };
        snapshot.score.period2 = {
          home: ev.homeScore.period2 ?? snapshot.score.period2?.home ?? null,
          away: ev.awayScore?.period2 ?? snapshot.score.period2?.away ?? null,
        };
      }
      if (ev.awayScore !== undefined) {
        snapshot.score.away = providerScoreValue(ev.awayScore, snapshot.score.away);
      }
      applyProviderMinute(snapshot.score, ev, previousStatus, nextStatus);
    } else if (subType === "incidents") {
      const rawIncidents = data.incidents || data.data?.incidents || (Array.isArray(data) ? data : []);
      if (!Array.isArray(rawIncidents) || !rawIncidents.length) return;
      const parsed: LiveIncident[] = [];
      for (const inc of rawIncidents.slice(0,500)) {
        if (!inc || typeof inc.incidentType !== "string" || typeof inc.time !== "number" || !Number.isFinite(inc.time) || inc.time < 0) continue;
        let type: LiveIncident["type"] = "other";
        const rawType = String(inc.incidentType || "").toLowerCase();
        if (rawType.includes("goal")) type = "goal";
        else if (rawType.includes("card")) type = "card";
        else if (rawType.includes("sub")) type = "substitution";
        else if (rawType.includes("period")) type = "period";
        else if (rawType.includes("var")) type = "var";
        else if (rawType.includes("injury")) type = "injury_time";

        let cardType: LiveIncident["cardType"] = undefined;
        if (type === "card") {
          if (inc.incidentClass === "yellow") cardType = "yellow";
          else if (inc.incidentClass === "red") cardType = "red";
          else if (inc.incidentClass === "yellowRed") cardType = "yellow_red";
        }

        parsed.push({
          id: String(inc.id || `${type}-${inc.time}-${inc.player?.name || ""}`),
          type,
          time: inc.time ?? 0,
          addedTime: inc.addedTime ?? null,
          isHome: typeof inc.isHome === "boolean" ? inc.isHome : undefined,
          playerName: inc.player?.name || inc.player?.shortName,
          playerInName: inc.playerIn?.name || inc.playerIn?.shortName,
          playerOutName: inc.playerOut?.name || inc.playerOut?.shortName,
          assistName: extractAssistName(inc),
          isPenaltyShootout: isPenaltyShootoutIncident(inc),
          cardType,
          score:
            inc.homeScore !== undefined && inc.awayScore !== undefined
              ? { home: inc.homeScore, away: inc.awayScore }
              : undefined,
          detail: inc.text || inc.incidentClass || inc.description,
          raw: inc,
        });
      }
      if (parsed.length > 0) {
        const byId = new Map((payload.type === "snapshot" ? [] : snapshot.incidents).map((incident) => [incident.id, incident]));
        for (const incident of parsed) byId.set(incident.id, incident);
        snapshot.incidents = Array.from(byId.values()).sort((a, b) => a.time - b.time);
        reconcileScoreFromIncidents(snapshot, snapshot.incidents);
        this.markArchive(matchId,"incidents",payload,snapshot.incidents,payload.type==="snapshot");
      } else return;
    } else if (subType === "stats") {
      const groups=normalizeStats(data);
      if(!groups.length)return;
      snapshot.stats=mergeArchivedStats(snapshot.stats,groups);
      this.markArchive(matchId,"stats",payload,snapshot.stats,payload.type==="snapshot");
    } else if (subType === "lineups") {
      const lineups=normalizeLineups(data,null);
      if(!lineups)return;
      snapshot.lineups=mergeArchivedLineups(snapshot.lineups,lineups);
      if(snapshot.lineups)this.markArchive(matchId,"lineups",payload,snapshot.lineups,payload.type==="snapshot");
    } else if (subType === "odds") {
      const marketsRaw = data.markets || data.data?.markets || [];
      const parsedMarkets: LiveOddsMarket[] = [];
      for (const m of marketsRaw) {
        parsedMarkets.push({
          name: m.marketName,
          choices: (m.choices || []).map((c: any) => ({
            name: c.name,
            value: c.fractionalValue || c.decimalValue || "",
            fractionalValue: c.fractionalValue,
            change: c.change,
          })),
        });
      }
      if (parsedMarkets.length > 0) {
        snapshot.odds = parsedMarkets;
      }
    }

    // Notify listeners (UI drawers)
    // Rich lineup/statistics frames are never authority for a canonical score.
    if(!subType || subType==="incidents")this.pendingScore.set(matchId,{});
    this.broadcast(matchId, snapshot);

    // Persist to MongoDB debounced
    this.persistMatchState(matchId, snapshot);
  }

  private handleLiveScoresMessage(data: any) {
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data.events)
        ? data.events
        : Array.isArray(data.data?.events)
          ? data.data.events
          : Array.isArray(data.updates)
            ? data.updates
            : [data.event || data.data?.event || data];

    // The global channel can carry fixtures outside LowBlock's tracked
    // competitions. Persisting all of them creates unbounded Mongo writes,
    // Redis calls and in-memory snapshots. Ingest only explicitly subscribed
    // match IDs from the bounded active-match worker.
    const trackedIds = new Set(
      getSportsApiWsManager().getStatus().activeSubscriptions
        .filter((channel) => /^match:\d+$/.test(channel))
        .map((channel) => channel.slice("match:".length)),
    );
    for (const item of list) {
      if (!item) continue;
      const ev = expandProviderDelta(item.event || item);
      const matchId = providerEventId(ev);
      if (!matchId || !trackedIds.has(matchId)) continue;

      {
        const snap = this.getSnapshot(matchId);
        snap.rawProviderPayload ||= {};
        snap.rawProviderPayload.liveScores = item;
        snap.lastUpdateAt = Date.now();

        const previousStatus = snap.score.status;
        const nextStatus=canonicalLiveStatus(ev);
        if(preserveFinalScore(snap.score,nextStatus))continue;
        if(nextStatus){
          this.confirmedStatus.add(matchId);
          snap.score.status=nextStatus;
          snap.score.statusDescription=ev.status?.description??ev.statusDescription;
        }
        if (ev.homeScore !== undefined) {
          snap.score.home = providerScoreValue(ev.homeScore, snap.score.home);
          snap.score.penalties = {
            home: providerPenaltyValue(ev.homeScore, snap.score.penalties?.home ?? null),
            away: providerPenaltyValue(ev.awayScore, snap.score.penalties?.away ?? null),
          };
          snap.score.period1 = {
            home: ev.homeScore.period1 ?? snap.score.period1?.home ?? null,
            away: ev.awayScore?.period1 ?? snap.score.period1?.away ?? null,
          };
          snap.score.period2 = {
            home: ev.homeScore.period2 ?? snap.score.period2?.home ?? null,
            away: ev.awayScore?.period2 ?? snap.score.period2?.away ?? null,
          };
        }
        if (ev.awayScore !== undefined) {
          snap.score.away = providerScoreValue(ev.awayScore, snap.score.away);
        }
        applyProviderMinute(snap.score, ev, previousStatus, nextStatus);

        this.pendingScore.set(matchId,{});
        this.broadcast(matchId, snap);
        this.persistMatchState(matchId, snap);
      }
    }
  }

  private broadcast(matchId: string, snapshot: LiveMatchSnapshot) {
    const listeners = this.listeners.get(matchId);
    if (listeners) {
      for (const listener of listeners) {
        try {
          listener(snapshot);
        } catch (err) {
          console.error("[MatchMonitor] Listener error:", err);
        }
      }
    }
  }

  private lastDbSync = new Map<string, number>();
  private persistInFlight = new Map<string, Promise<void>>();
  private persistTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private scoredFinishedMatches = new Map<string, string>();

  private scheduleTrailingPersist(matchId: string, snapshot: LiveMatchSnapshot, delayMs: number) {
    if (this.persistTimers.has(matchId)) return;
    const timer = setTimeout(() => {
      this.persistTimers.delete(matchId);
      // Read the latest mutable snapshot. Persisting the first delta would
      // otherwise overwrite later score, lineup or final-whistle updates.
      void this.persistMatchState(matchId, this.snapshots.get(matchId) ?? snapshot);
    }, Math.max(1, delayMs));
    timer.unref?.();
    this.persistTimers.set(matchId, timer);
  }

  private async persistMatchState(matchId: string, snapshot: LiveMatchSnapshot) {
    // A second update arriving during an active write must eventually flush.
    // A bare 5-second early return can permanently lose the final whistle
    // when no further WebSocket message arrives.
    if (this.persistInFlight.has(matchId)) {
      this.scheduleTrailingPersist(matchId, snapshot, 1_000);
      return;
    }
    const now = Date.now();
    const last = this.lastDbSync.get(matchId) || 0;
    if (now - last < 5_000) {
      this.scheduleTrailingPersist(matchId, snapshot, 5_000 - (now - last));
      return;
    }
    this.lastDbSync.set(matchId, now);
    const persistJob = this.persistMatchStateInternal(matchId, snapshot).finally(() => {
      this.persistInFlight.delete(matchId);
    });
    this.persistInFlight.set(matchId, persistJob);
    await persistJob;
  }

  private async persistMatchStateInternal(matchId: string, snapshot: LiveMatchSnapshot) {
    if (!isSportsApiRealtimeEnabled()) return;
    const pending=new Map(this.pendingArchive.get(matchId));
    const scoreToken=this.pendingScore.get(matchId);
    try {
      const db = await getDb();

      // 1. Update matches collection with latest score/status
      const updateFields: any = {
        updatedAt: new Date(),
      };
      // A stats or lineup packet can arrive before the first score packet.
      // Do not write the empty snapshot’s default scheduled status over a real fixture.
      if (this.confirmedStatus.has(matchId) || snapshot.score.status !== "SCHEDULED") updateFields.status = snapshot.score.status;
      if (snapshot.score.home !== null && snapshot.score.home !== undefined) {
        updateFields.homeGoals = snapshot.score.home;
      }
      if (snapshot.score.away !== null && snapshot.score.away !== undefined) {
        updateFields.awayGoals = snapshot.score.away;
      }
      if (snapshot.score.penalties) {
        updateFields.homePenaltyGoals = snapshot.score.penalties.home;
        updateFields.awayPenaltyGoals = snapshot.score.penalties.away;
      }
      if (snapshot.score.status !== "SCHEDULED" && snapshot.score.providerMinute !== undefined) updateFields.providerMinute = snapshot.score.providerMinute;
      if ((snapshot.score.status === "LIVE" && snapshot.score.providerMinute !== undefined) || snapshot.score.elapsed != null) {
        updateFields.elapsed = snapshot.score.elapsed;
      }

      const matchFilter={provider:"sportsapi",providerMatchId:matchId};
      const current=await db.collection<any>("matches").findOne(matchFilter,{projection:{status:1,homeGoals:1,awayGoals:1,homePenaltyGoals:1,awayPenaltyGoals:1,elapsed:1}});
      if(!current)return;
      const terminal=["FINISHED","FT","AET","VOID","CANCELLED","POSTPONED"];
      if(terminal.includes(current.status)&&snapshot.score.status!=="FINISHED"){
        snapshot.score={...snapshot.score,providerMinute:null,status:current.status,home:current.homeGoals??null,away:current.awayGoals??null,elapsed:current.elapsed??null,penalties:{home:current.homePenaltyGoals??null,away:current.awayPenaltyGoals??null}};
        for(const key of Object.keys(updateFields))if(key!=="updatedAt")delete updateFields[key];
      }
      // Keep canonical score/status if a detail-only frame arrives after restart.
      if(!this.confirmedStatus.has(matchId)&&snapshot.score.status==="SCHEDULED"&&current.status!=="SCHEDULED"){
        snapshot.score.status=current.status;
        snapshot.score.home??=current.homeGoals??null;
        snapshot.score.away??=current.awayGoals??null;
        if (snapshot.score.status === "LIVE" && snapshot.score.providerMinute != null) {
          snapshot.score.elapsed = snapshot.score.providerMinute;
          updateFields.providerMinute = snapshot.score.providerMinute;
          updateFields.elapsed = snapshot.score.elapsed;
        }
      }
      if(scoreToken&&Object.keys(updateFields).length>1)await db.collection("matches").updateOne(
        {...matchFilter,...(snapshot.score.status==="FINISHED"?{}:{status:{$nin:terminal}})},
        {$set:updateFields},
      );

      // 2. Persist to matchDetails collection
      const detailsUpdate: any = {
        matchId,
        provider: "sportsapi",
        ...(scoreToken&&(this.confirmedStatus.has(matchId) || snapshot.score.status === "FINISHED" || snapshot.score.home != null || snapshot.score.away != null) ? { score: snapshot.score } : {}),
        updatedAt: new Date(),
      };
      for(const [key,value] of Object.entries(snapshot.rawProviderPayload??{}))if(scoreToken&&["score","liveScores"].includes(key))detailsUpdate["rawProviderPayload."+key]=value;
      // Save only channels with newly accepted data. In-memory values from
      // before a restart or recovery cannot rewrite unrelated archived fields.
      const prior=pending.size?await db.collection<any>("matchDetails").findOne({matchId,provider:"sportsapi"},{projection:{incidents:1,stats:1,lineups:1}}):null;
      for(const [kind,entry] of pending){
        if(kind==="lineups")detailsUpdate.lineups=mergeArchivedLineups(prior?.lineups,entry.value as LiveLineups);
        if(kind==="stats")detailsUpdate.stats=mergeArchivedStats(prior?.stats??[],entry.value as LiveStatGroup[]);
        if(kind==="incidents")detailsUpdate.incidents=mergeArchivedIncidents(prior?.incidents??[],entry.value as LiveIncident[],entry.fullSnapshot);
        detailsUpdate["rawProviderPayload."+kind]=entry.raw;
        detailsUpdate["channelArchive."+kind]={receivedAt:entry.receivedAt,source:"websocket",mode:entry.fullSnapshot?"snapshot":"update"};
      }
      if (snapshot.odds && snapshot.odds.length > 0) {
        detailsUpdate.odds = snapshot.odds;
      }

      await db.collection("matchDetails").updateOne(
        { matchId, provider: "sportsapi" },
        {
          $set: detailsUpdate,
          $setOnInsert: { createdAt: new Date() },
        },
        { upsert: true },
      );

      const remaining=this.pendingArchive.get(matchId);
      if(remaining){for(const [kind,entry] of pending)if(remaining.get(kind)===entry)remaining.delete(kind);if(!remaining.size)this.pendingArchive.delete(matchId)}
      // Populate Redis from the durable merged record so a partial frame cannot hide previously stored data.
      const merged=await db.collection<any>("matchDetails").findOne({matchId,provider:"sportsapi"},{projection:{score:1,incidents:1,stats:1,lineups:1}});
      if(merged)await writeCachedLiveMatch(matchId,{score:merged.score??snapshot.score,incidents:merged.incidents??[],stats:merged.stats??[],lineups:merged.lineups??null});

      // 3. Trigger score engine if match is newly finished
      if (scoreToken&&((snapshot.score.status === "FINISHED" && snapshot.score.home != null && snapshot.score.away != null) || (this.confirmedStatus.has(matchId) && this.scoredFinishedMatches.has(matchId) && snapshot.score.status !== "FINISHED"))) {
        const fingerprint = JSON.stringify([snapshot.score.status, snapshot.score.home, snapshot.score.away, snapshot.score.penalties ?? null]);
        if (this.scoredFinishedMatches.get(matchId) !== fingerprint) {
          const { queueFinishedMatchScoring } = await import("./scoringBatch");
          await queueFinishedMatchScoring(matchId);
          this.scoredFinishedMatches.set(matchId, fingerprint);
        }
      }
      if(scoreToken&&this.pendingScore.get(matchId)===scoreToken)this.pendingScore.delete(matchId);
    } catch (err) {
      console.error("[MatchMonitor] Failed to persist state to MongoDB:", err);
      // Preserve live updates through transient Mongo outages. Never retry
      // from unit tests or browser processes, only the ingestion worker.
      if (process.env.LOWBLOCK_LIVE_INGESTION_WORKER === "true") {
        this.scheduleTrailingPersist(matchId, snapshot, 30_000);
      }
    }
  }
}

// Global singleton
const globalForMonitor = globalThis as unknown as {
  matchMonitorService?: MatchMonitorService;
};

export function getMatchMonitorService(): MatchMonitorService {
  if (!globalForMonitor.matchMonitorService) {
    globalForMonitor.matchMonitorService = new MatchMonitorService();
  }
  return globalForMonitor.matchMonitorService;
}
