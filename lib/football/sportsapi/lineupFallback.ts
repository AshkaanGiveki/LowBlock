import { env } from "@/lib/env";
import { normalizeLineups } from "./normalizeLive";
import type { LiveLineups } from "./matchMonitor";
import { getMatchMonitorService, type LiveMatchSnapshot } from "./matchMonitor";
import { fetchSportsApi } from "./rest";

const CACHE_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 8_000;
const cache = new Map<string, { expiresAt: number; value: LiveLineups | null }>();
const inflight = new Map<string, Promise<LiveLineups | null>>();
const recoveryCache = new Map<string, { expiresAt: number; value: LiveMatchSnapshot | null }>();
const recoveryInflight = new Map<string, Promise<LiveMatchSnapshot | null>>();

/**
 * Fetch a missing lineup snapshot over the provider's WebSocket channel.
 * This is a bounded recovery path for serverless deployments where the
 * long-lived ingestion worker is unavailable. It never uses the metered REST
 * API and never exposes the provider key to the browser.
 */
export function fetchLineupsSnapshot(matchId: string): Promise<LiveLineups | null> {
  const id = String(matchId);
  const apiKey = env.SPORTSAPI_API_KEY || process.env.SPORTSAPI_API_KEY;
  if (!/^\d+$/.test(id) || !apiKey) return Promise.resolve(null);
  const now = Date.now();
  const cached = cache.get(id);
  if (cached && cached.expiresAt > now) return Promise.resolve(cached.value);
  const existing = inflight.get(id);
  if (existing) return existing;

  const request = new Promise<LiveLineups | null>((resolve) => {
    let settled = false;
    const finish = (value: LiveLineups | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { socket?.close(); } catch { /* already closed */ }
      cache.set(id, { expiresAt: Date.now() + CACHE_TTL_MS, value });
      resolve(value);
    };
    let socket: WebSocket | null = null;
    const timeout = setTimeout(() => finish(null), REQUEST_TIMEOUT_MS);
    try {
      const endpoint = new URL(env.SPORTSAPI_WS_URL || "wss://api.sportsapipro.com/v2/football/ws");
      endpoint.searchParams.set("x-api-key", apiKey);
      socket = new WebSocket(endpoint.toString());
      socket.onopen = () => socket?.send(JSON.stringify({ action: "subscribe", channel: `match:${id}:lineups` }));
      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
          if (payload?.channel !== `match:${id}:lineups`) return;
          if (payload?.type === "error" || payload?.data?.error) return finish(null);
          const lineups = normalizeLineups(payload, null);
          if (lineups?.home.players.length || lineups?.away.players.length) finish(lineups);
        } catch { /* Ignore malformed provider frames. */ }
      };
      socket.onerror = () => finish(null);
      socket.onclose = () => finish(null);
    } catch { finish(null); }
  }).finally(() => inflight.delete(id));
  inflight.set(id, request);
  return request;
}

function providerMinute(match: any): number | undefined {
  const status = String(match?.status?.type ?? "").toLowerCase();
  const code = Number(match?.status?.code);
  if (!status.includes("progress") && ![6, 7, 31, 32, 41, 42, 43, 50].includes(code)) return undefined;
  if (code === 31 || /half.?time/i.test(String(match?.status?.description ?? ""))) return 45;
  const timestamp = Number(match?.statusTime?.timestamp ?? match?.time?.currentPeriodStartTimestamp ?? match?.currentPeriodStartTimestamp);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return undefined;
  const initial = Number(match?.statusTime?.initial ?? match?.time?.initial ?? 0);
  return Math.max(0, Math.min(150, Math.floor(initial + (Date.now() / 1000 - timestamp) / 60)));
}

/** Recover score/status plus rich channels when the long-lived worker missed a match. */
export function recoverMatchSnapshot(matchId: string): Promise<LiveMatchSnapshot | null> {
  const id = String(matchId);
  if (!/^\d+$/.test(id) || process.env.NODE_ENV === "test" || !(env.SPORTSAPI_API_KEY || process.env.SPORTSAPI_API_KEY)) return Promise.resolve(null);
  const cached = recoveryCache.get(id);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value);
  const running = recoveryInflight.get(id);
  if (running) return running;

  const request = (async () => {
    const monitor = getMatchMonitorService();
    const stateResponse = await fetchSportsApi<any>(`/match/${id}`);
    const providerMatch = (stateResponse as any)?.match;
    if (providerMatch) {
      const minute = providerMinute(providerMatch);
      monitor.handleWsMessage(`match:${id}`, {
        type: "update",
        data: {
          id,
          status: providerMatch.status,
          homeScore: providerMatch.homeScore,
          awayScore: providerMatch.awayScore,
          ...(minute === undefined ? {} : { minute }),
        },
        __lowblockRecovery: true,
      });
    }

    await new Promise<void>((resolve) => {
      let socket: WebSocket | null = null;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        try { socket?.close(); } catch { /* already closed */ }
        resolve();
      };
      const timeout = setTimeout(finish, 4_000);
      try {
        const endpoint = new URL(env.SPORTSAPI_WS_URL || "wss://api.sportsapipro.com/v2/football/ws");
        endpoint.searchParams.set("x-api-key", env.SPORTSAPI_API_KEY || process.env.SPORTSAPI_API_KEY || "");
        socket = new WebSocket(endpoint.toString());
        const channels = [`match:${id}:incidents`, `match:${id}:stats`, `match:${id}:lineups`];
        const received = new Set<string>();
        socket.onopen = () => channels.forEach(channel => socket?.send(JSON.stringify({ action: "subscribe", channel })));
        socket.onmessage = event => {
          try {
            const payload = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
            const channel = String(payload?.channel || "");
            if (!channels.includes(channel) || payload?.type === "error" || payload?.data?.error) return;
            monitor.handleWsMessage(channel, { ...payload, __lowblockRecovery: true });
            if (payload.type === "snapshot") received.add(channel);
            if (received.size === channels.length) finish();
          } catch { /* Ignore malformed provider frames. */ }
        };
        socket.onerror = finish;
        socket.onclose = finish;
      } catch { finish(); }
    });

    const snapshot = monitor.getSnapshot(id);
    recoveryCache.set(id, { expiresAt: Date.now() + CACHE_TTL_MS, value: snapshot });
    return snapshot;
  })().catch(() => null).finally(() => recoveryInflight.delete(id));
  recoveryInflight.set(id, request);
  return request;
}
