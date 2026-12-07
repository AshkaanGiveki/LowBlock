"use client";

import { useEffect, useState } from "react";
import { matchPhase } from "@/lib/football/intelligence/presentation";

export type Section = "predictions" | "stats" | "timeline" | "lineups" | "replay" | "h2h" | "form" | "standings";

export type MatchIntel = {
  match: any;
  live: {
    quality?: { incidents: { state: string; expectedGoals: {home:number|null;away:number|null}; recordedGoals: {home:number;away:number} } };
    score?: { home: number | null; away: number | null; elapsed?: number | null; status?: string; penalties?: { home: number | null; away: number | null } };
    incidents?: Array<any>;
    stats?: Array<{ groupName: string; items: Array<any> }>;
    lineups?: any;
    updatedAt?: string | null;
  } | null;
  historical?: {
    local?: {
      form?: { home?: Array<any>; away?: Array<any> };
      h2h?: Array<any>;
      coverage?: string;
    };
    h2h?: Array<any>;
    providerHistory?: {
      source: "sportsapi"; updatedAt?: string;
      form?: { home?: { fixtures?: Array<any>; results?: Array<"W" | "D" | "L">; position?: number | null }; away?: { fixtures?: Array<any>; results?: Array<"W" | "D" | "L">; position?: number | null } };
      duel?: { homeWins: number; draws: number; awayWins: number };
    };
    standings?: Array<any>;
    standingsVerified?: boolean;
    standingsUpdatedAt?: string;
    standingsKind?: "LEAGUE" | "TOURNAMENT" | "INTERNATIONAL";
    standingType?: "league" | "mixed" | "cup_or_groups";
  } | null;
  availability: Record<string, boolean>;
  source?: { form?: string; h2h?: string; live?: string };
};

function pollingDelay(match: any, live: MatchIntel["live"]): number | null {
  const phase = matchPhase(live?.score?.status || match?.status);
  if (phase === "finished" || phase === "other") return null;
  if (phase === "live") return 30_000;
  const until = new Date(match?.kickoffAt ?? 0).getTime() - Date.now();
  return until > 90 * 60_000 ? 600_000 : until > -3 * 60 * 60_000 ? 90_000 : 300_000;
}

export function useMatchIntelligence(matchId: string, match: any, mode: "intelligence" | "live" | null) {
  const { provider, status, kickoffAt } = match ?? {};
  const [info, setInfo] = useState<MatchIntel | null>(null);
  const [error, setError] = useState(false);
  const [lastChecked, setLastChecked] = useState<number | null>(null);

  useEffect(() => {
    if (!mode) return;
    const initialMatch = { provider, status, kickoffAt };
    if (mode === "live" && pollingDelay(initialMatch, null) === null) return;

    const controller = new AbortController();
    const url = "/api/matches/" + encodeURIComponent(matchId) + "/" + mode +
      (provider ? "?provider=" + encodeURIComponent(provider) : "");
    let etag: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let latest: MatchIntel | null = null;
    let refreshing = false;
    const clear = () => { if (timer) clearTimeout(timer); timer = null; };

    const refresh = async () => {
      if (controller.signal.aborted || refreshing || document.visibilityState === "hidden") return;
      refreshing = true;
      try {
        const response = await fetch(url, {
          cache: "no-store",
          signal: controller.signal,
          headers: etag ? { "If-None-Match": etag } : {},
        });
        if (response.status !== 304) {
          if (!response.ok) throw new Error("Match details unavailable");
          const payload = await response.json();
          latest = mode === "intelligence" ? payload as MatchIntel : {
            match: null,
            live: {
              score: payload.score,
              incidents: payload.incidents,
              stats: payload.stats,
              lineups: payload.lineups,
              updatedAt: payload.lastUpdateAt ? new Date(payload.lastUpdateAt).toISOString() : null,
            },
            availability: {},
          };
          if (!controller.signal.aborted) setInfo(latest);
          etag = response.headers.get("etag");
        }
        if (!controller.signal.aborted) {
          setError(false);
          setLastChecked(Date.now());
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        refreshing = false;
        if (!controller.signal.aborted && document.visibilityState === "visible") {
          const delay = pollingDelay(latest?.match || initialMatch, latest?.live ?? null);
          if (delay !== null || !latest) timer = setTimeout(refresh, (delay ?? 30_000) + Math.floor(Math.random() * 5000));
        }
      }
    };
    const onVisibility = () => {
      clear();
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      clear();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [matchId, mode, provider, status, kickoffAt]);

  return { info, error, lastChecked, loading: mode === "intelligence" && !info && !error };
}
