import { getSportsApiWsManager, isSportsApiRealtimeEnabled } from "./ws";
import { getDb } from "@/lib/db/mongo";
import { writeCachedLiveMatch } from "@/lib/football/intelligence/liveCache";

export type LiveMatchScore = {
  home: number | null;
  away: number | null;
  penalties?: { home: number | null; away: number | null };
  period1?: { home: number | null; away: number | null };
  period2?: { home: number | null; away: number | null };
  status: string;
  elapsed: number | null;
  statusDescription?: string;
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

export type LiveLineups = {
  confirmed: boolean;
  home: {
    formation?: string;
    players: LiveLineupPlayer[];
    substitutes: LiveLineupPlayer[];
  };
  away: {
    formation?: string;
    players: LiveLineupPlayer[];
    substitutes: LiveLineupPlayer[];
  };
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

/** SportsAPI live updates use flattened delta keys such as
 * `homeScore.current` and `status.code`. Rebuild the nested shape before
 * applying them so deltas are never silently discarded. */
function expandProviderDelta(value: any): any {
  if (Array.isArray(value)) return value.map(expandProviderDelta);
  if (!value || typeof value !== "object") return value;

  const output: Record<string, any> = {};
  for (const [key, raw] of Object.entries(value)) {
    const expanded = expandProviderDelta(raw);
    if (!key.includes(".")) {
      output[key] = expanded;
      continue;
    }

    const parts = key.split(".");
    let cursor = output;
    for (const part of parts.slice(0, -1)) {
      cursor[part] ||= {};
      cursor = cursor[part];
    }
    cursor[parts.at(-1)!] = expanded;
  }
  return output;
}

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

function providerScoreValue(value: any, fallback: number | null): number | null {
  if (typeof value === "number") return value;
  if (!value || typeof value !== "object") return fallback;
  return value.display ?? value.current ?? value.normaltime ?? fallback;
}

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

function providerPeriodStart(event: any): number | null {
  const timestamp =
    event?.time?.currentPeriodStartTimestamp ??
    event?.statusTime?.timestamp ??
    event?.currentPeriodStartTimestamp;
  const numeric = Number(timestamp);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return numeric > 1e11 ? numeric / 1000 : numeric;
}

// Use a supplied match minute or a provider period anchor plus a known phase.
function providerElapsed(event: any): number | null {
  for (const value of [event?.time?.minute, event?.time?.elapsed, event?.minute, event?.elapsed]) {
    if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 150) return Math.floor(value);
  }
  const description = String(event?.status?.description ?? event?.status ?? "").toUpperCase();
  if (/HALF.?TIME/.test(description)) return 45;
  const code = Number(event?.status?.code);
  const offset = /2ND HALF|SECOND HALF/.test(description) || code === 7 ? 45
    : /1ST HALF|FIRST HALF/.test(description) || code === 6 ? 0
    : /EXTRA TIME.*2ND|2ND.*EXTRA TIME/.test(description) ? 105
    : /EXTRA TIME.*1ST|1ST.*EXTRA TIME/.test(description) ? 90
    : null;
  const start = providerPeriodStart(event);
  if (start == null || offset == null) return null;
  const minutes = Math.floor((Date.now() / 1000 - start) / 60);
  return minutes >= 0 && minutes <= 70 ? offset + minutes : null;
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
  if (latestScore) {
    snapshot.score.home = latestScore.home;
    snapshot.score.away = latestScore.away;
  }

  const periodDetails = incidents
    .filter((incident) => incident.type === "period")
    .map((incident) => String(incident.detail || "").toLowerCase());
  if (periodDetails.some((detail) => detail.includes("ft") || detail.includes("full time") || detail.includes("ended"))) {
    snapshot.score.status = "FINISHED";
    const finalIncident = incidents.filter(incident => incident.type === "period" && /\bft\b|full time|ended/i.test(String(incident.detail ?? ""))).at(-1);
    if (finalIncident && Number.isFinite(finalIncident.time) && finalIncident.time > 0) snapshot.score.elapsed = finalIncident.time;
  }
}

class MatchMonitorService {
  private snapshots = new Map<string, LiveMatchSnapshot>();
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
          this.persistInFlight.has(id) || this.persistTimers.has(id)) continue;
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
        if (existing.score) snapshot.score = { ...snapshot.score, ...existing.score };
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
        snapshot.score.elapsed ??= matchRecord.elapsed ?? null;
        if (snapshot.score.status === "LIVE") {
          const elapsed = providerElapsed(matchRecord.rawApiResponse);
          if (elapsed != null) {
            snapshot.score.elapsed = elapsed;
          } else if (snapshot.score.elapsed === 1) {
            // A persisted fallback value of 1 is not trustworthy. Do not
            // show a false minute until the provider supplies a clock anchor.
            snapshot.score.elapsed = null;
          }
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
    if (!payload || !isSportsApiRealtimeEnabled()) return;
    const data = expandProviderDelta(payload?.data || payload);
    if (!data) return;

    // Handle global live-scores feed
    if (channel === "live-scores" || channel === "live-scores:football") {
      this.handleLiveScoresMessage(data);
      return;
    }

    // Check if channel belongs to a match
    const matchMatch = channel.match(/^match:(\d+)(?::(incidents|stats|lineups|odds))?$/);
    if (!matchMatch) return;

    const matchId = matchMatch[1];
    if (process.env.NODE_ENV !== "test" && !getSportsApiWsManager().getStatus().activeSubscriptions.includes("match:" + matchId)) return;
    const subType = matchMatch[2]; // undefined (score/match), incidents, stats, lineups, odds

    const snapshot = this.getSnapshot(matchId);
    snapshot.rawProviderPayload ||= {};
    snapshot.rawProviderPayload[subType || "score"] = payload;
    snapshot.lastUpdateAt = Date.now();

    if (!subType) {
      // Main match update (score, status, time)
      const ev = data.event || data.match || data.data?.event || data.data?.match || data;
      if (ev.status) {
        this.confirmedStatus.add(matchId);
        const type = String(ev.status.type || "").toLowerCase();
        const desc = String(ev.status.description || "").toUpperCase();
        if (type === "finished" || desc === "ENDED" || desc === "FT" || desc === "AET" || desc === "AFTER ET" || ev.status.code === 100) {
          snapshot.score.status = "FINISHED";
        } else if (type === "inprogress" || desc === "INPROGRESS" || desc === "1ST HALF" || desc === "2ND HALF" || desc === "HALFTIME") {
          snapshot.score.status = "LIVE";
        } else if (type === "notstarted" || desc === "NOT STARTED" || ev.status.code === 0) {
          snapshot.score.status = "SCHEDULED";
          snapshot.score.elapsed = null;
        } else {
          snapshot.score.status = desc || snapshot.score.status;
        }
        snapshot.score.statusDescription = ev.status.description;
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
      if (snapshot.score.status === "SCHEDULED") snapshot.score.elapsed = null;
      else snapshot.score.elapsed = providerElapsed(ev) ?? snapshot.score.elapsed;
    } else if (subType === "incidents") {
      const rawIncidents = data.incidents || data.data?.incidents || (Array.isArray(data) ? data : []);
      const parsed: LiveIncident[] = [];
      for (const inc of rawIncidents) {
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
          isHome: Boolean(inc.isHome),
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
        const byId = new Map(snapshot.incidents.map((incident) => [incident.id, incident]));
        for (const incident of parsed) byId.set(incident.id, incident);
        snapshot.incidents = Array.from(byId.values()).sort((a, b) => a.time - b.time);
        reconcileScoreFromIncidents(snapshot, snapshot.incidents);
      }
    } else if (subType === "stats") {
      const statsPayload = data.statistics || data.data?.statistics || data;
      const statsObj = Array.isArray(statsPayload) ? statsPayload : statsPayload?.periods || statsPayload?.groups || [];
      const groups: LiveStatGroup[] = [];
      for (const periodGroup of statsObj) {
        if (periodGroup.groups) {
          for (const g of periodGroup.groups) {
            groups.push({
              groupName: g.groupName || "Stats",
              items: (g.statisticsItems || []).map((it: any) => ({
                ...it,
                name: it.name || it.label || "Statistic",
                home: it.home ?? it.homeValue ?? "-",
                away: it.away ?? it.awayValue ?? "-",
                homeValue: it.homeValue,
                awayValue: it.awayValue,
                raw: it,
              })),
            });
          }
        }
      }
      if (groups.length > 0) {
        snapshot.stats = groups;
      }
    } else if (subType === "lineups") {
      const lineupsObj = data.home || data.away ? data : data.data || data;
      const homeRaw = lineupsObj.home || {};
      const awayRaw = lineupsObj.away || {};

      const parsePlayers = (list: any[]) =>
        (list || []).map((item: any) => ({
          id: item.player?.id || 0,
          name: item.player?.name || item.name || "Player",
          shortName: item.player?.shortName || item.shortName,
          number: item.player?.jerseyNumber || item.jerseyNumber || "",
          position: item.player?.position || item.position,
          substitute: Boolean(item.substitute),
        }));

      const homePlayers = parsePlayers(homeRaw.players);
      const awayPlayers = parsePlayers(awayRaw.players);

      if (homePlayers.length > 0 || awayPlayers.length > 0) {
        snapshot.lineups = {
          confirmed: Boolean(lineupsObj.confirmed),
          home: {
            formation: homeRaw.formation,
            players: homePlayers.filter((p) => !p.substitute),
            substitutes: homePlayers.filter((p) => p.substitute),
          },
          away: {
            formation: awayRaw.formation,
            players: awayPlayers.filter((p) => !p.substitute),
            substitutes: awayPlayers.filter((p) => p.substitute),
          },
        };
      }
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

        if (ev.status) {
          this.confirmedStatus.add(matchId);
          const statusObject = typeof ev.status === "object" ? ev.status : { description: ev.status };
          const type = String(statusObject.type || "").toLowerCase();
          const desc = String(statusObject.description || "").toUpperCase();
          if (type === "finished" || desc === "ENDED" || desc === "FT" || desc === "AET" || desc === "AFTER ET" || ev.status.code === 100) {
            snap.score.status = "FINISHED";
          } else if (type === "inprogress" || desc === "INPROGRESS" || desc === "1ST HALF" || desc === "2ND HALF" || desc === "HALFTIME") {
            snap.score.status = "LIVE";
          } else if (type === "notstarted" || desc === "NOT STARTED" || ev.status.code === 0) {
            snap.score.status = "SCHEDULED";
            snap.score.elapsed = null;
          } else {
            snap.score.status = desc || snap.score.status;
          }
          snap.score.statusDescription = statusObject.description;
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
        if (snap.score.status === "SCHEDULED") snap.score.elapsed = null;
        else snap.score.elapsed = providerElapsed(ev) ?? snap.score.elapsed;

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
    try {
      const db = await getDb();

      // 1. Update matches collection with latest score/status
      const updateFields: any = {
        updatedAt: new Date(),
      };
      // A stats or lineup packet can arrive before the first score packet.
      // Do not write the empty snapshot’s default scheduled status over a real fixture.
      if (this.confirmedStatus.has(matchId) || snapshot.score.status === "FINISHED") updateFields.status = snapshot.score.status;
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
      if (snapshot.score.elapsed !== null && snapshot.score.elapsed !== undefined) {
        updateFields.elapsed = snapshot.score.elapsed;
      }

      await db.collection("matches").updateOne(
        { provider: "sportsapi", providerMatchId: matchId },
        { $set: updateFields },
      );

      // 2. Persist to matchDetails collection
      const detailsUpdate: any = {
        matchId,
        provider: "sportsapi",
        ...(this.confirmedStatus.has(matchId) || snapshot.score.status === "FINISHED" || snapshot.score.home != null || snapshot.score.away != null ? { score: snapshot.score } : {}),
        rawProviderPayload: snapshot.rawProviderPayload || {},
        updatedAt: new Date(),
      };
      if (snapshot.incidents && snapshot.incidents.length > 0) {
        detailsUpdate.incidents = snapshot.incidents;
      }
      if (snapshot.stats && snapshot.stats.length > 0) {
        detailsUpdate.stats = snapshot.stats;
      }
      if (
        snapshot.lineups &&
        (snapshot.lineups.home.players.length > 0 || snapshot.lineups.away.players.length > 0)
      ) {
        detailsUpdate.lineups = snapshot.lineups;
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

      // Redis holds the latest lightweight live state; Mongo remains durable.
      await writeCachedLiveMatch(matchId, {
        score: snapshot.score,
        incidents: snapshot.incidents,
        stats: snapshot.stats,
        lineups: snapshot.lineups,
      });

      // 3. Trigger score engine if match is newly finished
      if ((snapshot.score.status === "FINISHED" && snapshot.score.home != null && snapshot.score.away != null) || (this.confirmedStatus.has(matchId) && this.scoredFinishedMatches.has(matchId) && snapshot.score.status !== "FINISHED")) {
        const fingerprint = JSON.stringify([snapshot.score.status, snapshot.score.home, snapshot.score.away, snapshot.score.penalties ?? null]);
        if (this.scoredFinishedMatches.get(matchId) !== fingerprint) {
          const { queueFinishedMatchScoring } = await import("./scoringBatch");
          await queueFinishedMatchScoring(matchId);
          this.scoredFinishedMatches.set(matchId, fingerprint);
        }
      }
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
