import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/mongo";
import { readCachedLiveMatch } from "@/lib/football/intelligence/liveCache";


/**
 * Read-only football intelligence: a single DB-backed request for the match
 * overview, historical insights and persisted realtime details.
 * Never contacts a football provider and never starts a WebSocket per viewer.
 * Missing data stays unavailable rather than being fabricated.
 */
export async function readMatchIntelligence(
  request: Request,
  { params }: { params: Promise<{ matchId: string }> },
) {
  const { matchId } = await params;
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(matchId)) {
    return NextResponse.json({ error: "Invalid match ID" }, { status: 400 });
  }

  const requestedProvider = new URL(request.url).searchParams.get("provider");
  if (requestedProvider && !["sportsapi", "football-api"].includes(requestedProvider)) {
    return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
  }
  const preferredProvider = requestedProvider || (process.env.FOOTBALL_DATA_PROVIDER === "api-football" ? "football-api" : "sportsapi");
  try {
    const db = await getDb();
    const [match, insights, cachedLive] = await Promise.all([
      db.collection<any>("matches").findOne(
        { provider: preferredProvider, providerMatchId: matchId },
        { projection: { _id: 0, provider: 1, providerMatchId: 1, leagueCode: 1, kickoffAt: 1, status: 1, homeTeam: 1, awayTeam: 1, homeGoals: 1, awayGoals: 1 } },
      ),
      db.collection<any>("footballMatchIntelligence")
        .find({ _id: { $in: ["sportsapi:" + matchId, "football-api:" + matchId] } })
        .limit(2).toArray(),
      readCachedLiveMatch(matchId),
    ]);
    if (!match || (requestedProvider && match.provider !== requestedProvider)) return NextResponse.json({ error: "Match not found" }, { status: 404 });
    const details = match.provider === "sportsapi" && cachedLive
      ? cachedLive
      : match.provider === "sportsapi"
        ? await db.collection<any>("matchDetails").findOne(
            { matchId, provider: "sportsapi" },
            { projection: { _id: 0, provider: 1, score: 1, incidents: 1, stats: 1, lineups: 1, updatedAt: 1 } },
          )
        : null;

    // Provider IDs are not interchangeable. SportsAPI snapshots must never be
    // attached to an API-Football fixture with a coincidentally equal ID.
    const snapshot = match.provider === "sportsapi" && details?.provider === "sportsapi" ? details : null;
    const historical = Array.isArray(insights)
      ? insights.find((item) => item.provider === match.provider) ?? null
      : null;
    const local = historical?.local ?? null;
    const providerHistory = match.provider === "sportsapi" ? historical?.providerHistory ?? null : null;
    const payload = {
      match,
      live: snapshot ? {
        score: snapshot.score ?? null,
        incidents: snapshot.incidents ?? [],
        stats: snapshot.stats ?? [],
        lineups: snapshot.lineups ?? null,
        updatedAt: details?.updatedAt ?? null,
      } : null,
      historical,
      source: {
        form: providerHistory?.form?.home?.fixtures?.length || providerHistory?.form?.away?.fixtures?.length ||
          providerHistory?.form?.home?.results?.length || providerHistory?.form?.away?.results?.length
          ? "sportsapi" : local?.form?.home?.length || local?.form?.away?.length ? "lowblock-partial" : "unavailable",
        h2h: providerHistory?.duel ? "sportsapi" : local?.h2h?.length ? "lowblock-partial" : "unavailable",
        live: snapshot ? "sportsapi-cached" : "unavailable",
      },
      availability: {
        live: Boolean(snapshot),
        incidents: Boolean(snapshot?.incidents?.length),
        stats: Boolean(snapshot?.stats?.length),
        lineups: Boolean(snapshot?.lineups?.home?.players?.length || snapshot?.lineups?.away?.players?.length),
        h2h: Boolean(providerHistory?.duel || local?.h2h?.length || historical?.h2h?.length),
        form: Boolean(providerHistory?.form?.home?.fixtures?.length || providerHistory?.form?.away?.fixtures?.length ||
          providerHistory?.form?.home?.results?.length || providerHistory?.form?.away?.results?.length ||
          local?.form?.home?.length || local?.form?.away?.length),
        standings: Boolean(historical?.standingsVerified === true && historical?.standings?.length),
      },
    };
    // Conditional responses reduce bandwidth when the worker has not changed
    // a snapshot. No provider requests or per-viewer upstream subscriptions.
    const body = JSON.stringify(payload);
    const etag = `"${createHash("sha256").update(body).digest("hex")}"`;
    const headers = {
      "Cache-Control": "private, max-age=0, must-revalidate",
      ETag: etag,
      Vary: "Accept-Encoding",
    };
    const previous = request.headers.get("if-none-match");
    if (previous?.split(",").some((tag) => tag.trim() === etag)) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(body, {
      status: 200,
      headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (error) {
    console.error("[MatchIntelligence] Read failed:", error);
    return NextResponse.json({ error: "Match intelligence temporarily unavailable" }, { status: 503 });
  }
}
