import { env } from "@/lib/env";
import { normalizeLineups } from "./normalizeLive";
import type { LiveLineups } from "./matchMonitor";

const CACHE_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 8_000;
const cache = new Map<string, { expiresAt: number; value: LiveLineups | null }>();
const inflight = new Map<string, Promise<LiveLineups | null>>();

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
