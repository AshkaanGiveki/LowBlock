"use client";
import { useEffect, useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import { MatchCentreView } from "@/components/MatchCentreView";
export type Section = "overview" | "timeline" | "stats" | "lineups" | "form" | "h2h" | "standings";
export type MatchIntel = {
  match: any;
  live: {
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
  } | null;
  availability: Record<string, boolean>;
  source?: { form?: string; h2h?: string; live?: string };
};

function isFinished(status: string) {
  return ["FINISHED", "FT", "AET", "VOID", "POSTPONED", "CANCELLED"].includes(status.toUpperCase());
}
function pollingDelay(match: any, live: MatchIntel["live"]): number | null {
  const status = String(live?.score?.status || match?.status || "SCHEDULED").toUpperCase();
  if (isFinished(status)) return null;
  if (["LIVE", "IN_PLAY", "PAUSED", "SUSPENDED", "1H", "2H", "HT", "ET", "PEN", "BREAK"].includes(status)) return 30_000;
  const start = new Date(match?.kickoffAt ?? 0).getTime();
  if (!Number.isFinite(start)) return 300_000;
  const until = start - Date.now();
  return until > 90 * 60_000 ? 600_000 : until > -3 * 60 * 60_000 ? 90_000 : 300_000;
}


export function MatchIntelligence({ matchId, initialMatch }: { matchId: string; initialMatch?: any }) {
  return <MatchIntelligenceSession key={(initialMatch?.provider ?? "") + ":" + matchId} matchId={matchId} initialMatch={initialMatch} />;
}

function MatchIntelligenceSession({ matchId, initialMatch }: { matchId: string; initialMatch?: any }) {
  const { language, t } = useLanguage();
  const [selected, setSelected] = useState<Section>("overview");
  const [info, setInfo] = useState<MatchIntel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [lastChecked, setLastChecked] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let etag: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let latest: MatchIntel | null = null;
    let refreshing = false;
    const clear = () => { if (timer) clearTimeout(timer); timer = null; };
    const refresh = async () => {
      if (!active || refreshing || document.visibilityState === "hidden") return;
      refreshing = true;
      try {
        const response = await fetch("/api/matches/" + encodeURIComponent(matchId) + "/intelligence" + (initialMatch?.provider ? "?provider=" + encodeURIComponent(initialMatch.provider) : ""), {
          cache: "no-store",
          signal: controller.signal,
          headers: etag ? { "If-None-Match": etag } : {},
        });
        if (response.status !== 304) {
          if (!response.ok) throw new Error("Match intelligence unavailable");
          latest = await response.json() as MatchIntel;
          if (active) setInfo(latest);
          etag = response.headers.get("etag");
        }
        if (active) { setError(false); setLastChecked(Date.now()); }
      } catch {
        if (active) setError(true);
      } finally {
        refreshing = false;
        if (active) setLoading(false);
        if (active && document.visibilityState === "visible") {
          const delay = pollingDelay(latest?.match || initialMatch, latest?.live ?? null);
          if (delay !== null || latest === null) timer = setTimeout(refresh, (delay ?? 30_000) + Math.floor(Math.random() * 5000));
        }
      }
    };
    const onVisibility = () => {
      clear();
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { active = false; controller.abort(); clear(); document.removeEventListener("visibilitychange", onVisibility); };
  }, [matchId, initialMatch?.provider]);


  return <MatchCentreView match={info?.match || initialMatch} info={info} selected={selected} onSelect={setSelected} loading={loading} error={error} lastChecked={lastChecked} language={language} t={t} />;
}
