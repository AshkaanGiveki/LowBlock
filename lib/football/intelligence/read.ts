import { WOMENS_FIXTURE_MONGO_EXCLUSIONS } from "@/lib/football/fixtureEligibility";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/mongo";
import { hydrateMatchTeams } from "./matchTeams";
import { matchElapsed } from "../sportsapi/minute";
import { fetchLineupsSnapshot, recoverMatchSnapshot } from "../sportsapi/lineupFallback";


/**
 * Read-only football intelligence: a single DB-backed request for the match
 * overview, historical insights and persisted realtime details.
 * Live fields are cache-backed. A missing pre-match lineup may use one bounded
 * provider WebSocket recovery request; no metered REST request is made.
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
  const preferredProvider = requestedProvider || (["api-football", "football-api", "current"].includes(process.env.FOOTBALL_DATA_PROVIDER ?? "") ? "football-api" : "sportsapi");
  try {
    const db = await getDb();
    const [match, insights, durableDetails] = await Promise.all([
      db.collection<any>("matches").findOne(
        { provider: preferredProvider, providerMatchId: matchId, duplicateOf: { $exists: false }, rawApiResponse: { $exists: true }, $nor: [{ leagueCode: "TR_SC", "rawApiResponse.league.id": 207 }, ...WOMENS_FIXTURE_MONGO_EXCLUSIONS] },
        { projection: {
          _id: 0, provider: 1, providerMatchId: 1, leagueCode: 1, seasonStartYear: 1, kickoffAt: 1, status: 1, homeTeam: 1, awayTeam: 1,
          homeGoals: 1, awayGoals: 1, elapsed: 1, providerMinute: 1, homePenaltyGoals: 1, awayPenaltyGoals: 1,
          "rawApiResponse.time.minute": 1, "rawApiResponse.time.elapsed": 1, "rawApiResponse.minute": 1, "rawApiResponse.elapsed": 1,
        } },
      ),
      db.collection<any>("footballMatchIntelligence")
        .find({ _id: { $in: [preferredProvider + ":" + matchId] } }, { projection: { provider: 1, local: 1, h2h: 1, providerHistory: 1, standings: 1, standingsVerified: 1, standingsUpdatedAt: 1, standingsKind: 1, standingType: 1, localUpdatedAt: 1 } })
        .limit(2).toArray(),
      preferredProvider==="sportsapi"
        ? db.collection<any>("matchDetails").findOne(
            { matchId, provider:"sportsapi" },
            { projection: { _id:0,provider:1,score:1,incidents:1,stats:1,lineups:1,updatedAt:1,channelArchive:1 } },
          )
        : Promise.resolve(null),
    ]);
    if (!match || (requestedProvider && match.provider !== requestedProvider)) return NextResponse.json({ error: "Match not found" }, { status: 404 });
    await hydrateMatchTeams(db,match);
    // Mongo is authoritative for all detail fields. A partial or expired Redis
    // snapshot must never hide an archived lineup, statistic or incident.
    let details = match.provider === "sportsapi" ? durableDetails : null;

    // The dedicated worker normally archives this channel. Recover a missing
    // pre-match snapshot over the provider WebSocket so serverless deployments
    // do not show an empty lineup when the worker lease is temporarily absent.
    const nowMs = Date.now();
    const kickoffAt = new Date(match.kickoffAt).getTime();
    const lineupWindow = kickoffAt >= nowMs - 3 * 60 * 60_000 && kickoffAt <= nowMs + 90 * 60_000;
    const needsLiveRecovery = match.provider === "sportsapi" && kickoffAt <= Date.now() &&
      (!details?.score || (details.score.status === "SCHEDULED" && !details.score.home && !details.score.away) ||
        !details?.stats?.length || !details?.incidents?.length);
    if (needsLiveRecovery) {
      const recovered = await recoverMatchSnapshot(matchId);
      if (recovered) {
        details = {
          ...(details ?? { provider: "sportsapi", matchId }),
          score: recovered.score,
          incidents: recovered.incidents,
          stats: recovered.stats,
          lineups: recovered.lineups,
          updatedAt: new Date(),
        };
        await db.collection<any>("matchDetails").updateOne(
          { provider: "sportsapi", matchId },
          { $set: { provider: "sportsapi", matchId, score: recovered.score, incidents: recovered.incidents, stats: recovered.stats, lineups: recovered.lineups, updatedAt: new Date() } },
          { upsert: true },
        );
        await db.collection<any>("matches").updateOne(
          { provider: "sportsapi", providerMatchId: matchId, status: { $nin: ["FINISHED", "CANCELLED", "POSTPONED"] } },
          { $set: { status: recovered.score.status, homeGoals: recovered.score.home, awayGoals: recovered.score.away, providerMinute: recovered.score.providerMinute ?? null, elapsed: recovered.score.elapsed ?? null, updatedAt: new Date() } },
        );
      }
    }
    if (match.provider === "sportsapi" && lineupWindow && !details?.lineups?.home?.players?.length && !details?.lineups?.away?.players?.length) {
      const lineups = await fetchLineupsSnapshot(matchId);
      if (lineups) {
        details = { ...(details ?? { provider: "sportsapi", matchId }), lineups, updatedAt: new Date() };
        await db.collection<any>("matchDetails").updateOne(
          { provider: "sportsapi", matchId },
          { $set: { provider: "sportsapi", matchId, lineups, updatedAt: new Date() } },
          { upsert: true },
        );
      }
    }

    // Provider IDs are not interchangeable. SportsAPI snapshots must never be
    // attached to an API-Football fixture with a coincidentally equal ID.
    const snapshot = match.provider === "sportsapi" && details?.provider === "sportsapi" ? details : null;
    // A stale archived snapshot must never make an upcoming fixture look like
    // it has already reached half-time. Keep pre-match lineups available, but
    // hide score, incidents and stats until the scheduled kickoff has passed.
    const futureKickoff = Number.isFinite(kickoffAt) && kickoffAt > nowMs + 90_000;
    const liveSnapshot = futureKickoff && snapshot
      ? {
          ...snapshot,
          score: { home: null, away: null, status: "SCHEDULED", elapsed: null },
          incidents: [],
          stats: [],
        }
      : snapshot;
    let historical = Array.isArray(insights)
      ? insights.find((item) => item.provider === match.provider) ?? null
      : null;
    // A standings refresh can complete just after the hourly intelligence
    // materializer. Read the verified table by competition as a safe fallback
    // so the match page becomes available immediately without another provider
    // request.
    if (match.provider === "sportsapi" && match.leagueCode && Number.isInteger(match.seasonStartYear) && historical?.standingsVerified !== true) {
      const table = await db.collection<any>("leagueStandings").findOne(
        { _id: "sportsapi:" + match.leagueCode + ":" + match.seasonStartYear, verified: true },
        { projection: { rows: 1, updatedAt: 1, competitionKind: 1, standingType: 1 } },
      );
      if (table?.rows?.length) historical = {
        ...(historical ?? { provider: match.provider, matchId }),
        standings: table.rows,
        standingsVerified: true,
        standingsUpdatedAt: table.updatedAt,
        standingsKind: table.competitionKind,
        standingType: table.standingType,
      };
    }
    const local = historical?.local ?? null;
    const providerHistory = match.provider === "sportsapi" ? historical?.providerHistory ?? null : null;
    const canonicalFinal = ["FINISHED", "FT", "AET", "VOID", "CANCELLED", "POSTPONED"].includes(String(match.status).toUpperCase());
    const cachedScore = snapshot?.score as any;
    const canonicalPreferred = canonicalFinal || !cachedScore || (cachedScore.status === "SCHEDULED" && match.status !== "SCHEDULED");
    const elapsed = matchElapsed(match, canonicalPreferred ? null : cachedScore);
    const score = canonicalPreferred ? { ...cachedScore, home: match.homeGoals ?? null, away: match.awayGoals ?? null, status: match.status, elapsed, penalties: { home: match.homePenaltyGoals ?? null, away: match.awayPenaltyGoals ?? null } } : { ...cachedScore, elapsed, home: cachedScore.home ?? match.homeGoals ?? null, away: cachedScore.away ?? match.awayGoals ?? null };
    const { providerMinute, rawApiResponse, ...publicMatch } = match;
    const publicMatchPayload = futureKickoff
      ? { ...publicMatch, status: "SCHEDULED", homeGoals: null, awayGoals: null, elapsed: null }
      : { ...publicMatch, elapsed };
    delete score.providerMinute;
    delete score.clockPeriod;
    const payload = {
      match: publicMatchPayload,
      live: liveSnapshot ? {
        score: futureKickoff ? { home: null, away: null, status: "SCHEDULED", elapsed: null } : score ?? null,
        incidents: liveSnapshot.incidents ?? [],
        stats: liveSnapshot.stats ?? [],
        lineups: liveSnapshot.lineups ?? null,
        updatedAt: details?.updatedAt ?? null,
      } : null,
      historical,
      source: {
        form: providerHistory?.form?.home?.fixtures?.length || providerHistory?.form?.away?.fixtures?.length ||
          providerHistory?.form?.home?.results?.length || providerHistory?.form?.away?.results?.length
          ? "sportsapi" : local?.form?.home?.length || local?.form?.away?.length ? "lowblock-partial" : "unavailable",
        h2h: providerHistory?.duel ? "sportsapi" : local?.h2h?.length ? "lowblock-partial" : "unavailable",
        live: liveSnapshot ? "sportsapi-cached" : "unavailable",
      },
      availability: {
        live: Boolean(liveSnapshot),
        incidents: Boolean(liveSnapshot?.incidents?.length),
        stats: Boolean(liveSnapshot?.stats?.length),
        lineups: Boolean(liveSnapshot?.lineups?.home?.players?.length || liveSnapshot?.lineups?.away?.players?.length),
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
