import { WOMENS_FIXTURE_MONGO_EXCLUSIONS } from "@/lib/football/fixtureEligibility";
import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth/session";
import { matchIntelligenceRolloutEnabled } from "@/lib/football/intelligence/rollout";
import { getDb } from "@/lib/db/mongo";
import { isPredictionLocked } from "@/lib/domain/predictionLock";
import { getDefendingChampionUserId } from "@/lib/awards/defendingChampion";
import { centralTeamLogo } from "@/lib/football/centralTeams";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ matchId: string }> },
) {
  const { matchId } = await params;
  const url = new URL(req.url);
  const clubId = url.searchParams.get("clubId");
  const includePredictions = url.searchParams.get("includePredictions") === "true";
  const requestedProvider = url.searchParams.get("provider");
  if (requestedProvider && !["football-api", "sportsapi"].includes(requestedProvider)) return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
  const preferredProvider = requestedProvider || (["api-football", "football-api", "current"].includes(process.env.FOOTBALL_DATA_PROVIDER ?? "") ? "football-api" : "sportsapi");
  const db = await getDb();
  const viewer = await currentUserId();
  const match = await db
    .collection<any>("matches")
    .findOne({
      provider: preferredProvider,
      providerMatchId: matchId,
      duplicateOf: { $exists: false }, rawApiResponse: { $exists: true }, $nor: [{ leagueCode: "TR_SC", "rawApiResponse.league.id": 207 }, ...WOMENS_FIXTURE_MONGO_EXCLUSIONS],
    });
  if (!match)
    return NextResponse.json({ error: "match not found" }, { status: 404 });

  // Keep the analytics drawer in sync with the match list: hydrate canonical
  // Persian names and central-team crest URLs before returning the match.
  const centralIds = [match.homeTeam?.centralTeamId, match.awayTeam?.centralTeamId].filter(Boolean);
  const centralRows = centralIds.length
    ? await db.collection<any>("centralTeams").find(
        { centralTeamId: { $in: centralIds } },
        { projection: { centralTeamId: 1, "names.fa": 1, logoUrl: 1, providerIds: 1 } },
      ).toArray()
    : [];
  const centralById = new Map(centralRows.map((row) => [String(row.centralTeamId), row]));
  for (const side of ["homeTeam", "awayTeam"] as const) {
    const team = match[side];
    const central = centralById.get(String(team?.centralTeamId));
    if (!team) continue;
    match[side] = {
      ...team,
      faName: central?.names?.fa || team.faName,
      logo: centralTeamLogo(central) || team.logoUrl || team.logo || null,
      logoUrl: centralTeamLogo(central) || team.logoUrl || team.logo || null,
    };
  }

  let viewerClubId: string | null = null;
  if (viewer) {
    const membership = await db
      .collection<any>("clubMemberships")
      .findOne({ userId: viewer, leftAt: null }, { projection: { clubId: 1 } });
    viewerClubId = membership?.clubId ? String(membership.clubId) : null;
  }

  if (clubId) {
    if (!viewer || !ObjectId.isValid(clubId))
      return NextResponse.json(
        { error: "Club access required" },
        { status: 403 },
      );
    const membership = await db
      .collection("clubMemberships")
      .findOne({ clubId, userId: viewer, leftAt: null });
    if (!membership)
      return NextResponse.json(
        { error: "Club membership required" },
        { status: 403 },
      );
  }

  // This request is strictly read-only. Never connect or subscribe to the
  // upstream provider when someone opens the match drawer.
  const persistedDetails = match.provider === "sportsapi"
    ? await db.collection<any>("matchDetails").findOne(
        { matchId, provider: "sportsapi" },
        { projection: { score: 1, incidents: 1, stats: 1, lineups: 1, updatedAt: 1 } },
      )
    : null;
  const liveDetails = persistedDetails ? {
    matchId,
    score: persistedDetails.score ?? {
      home: match.homeGoals ?? null,
      away: match.awayGoals ?? null,
      status: match.status,
      elapsed: match.elapsed ?? null,
    },
    incidents: persistedDetails.incidents ?? [],
    stats: persistedDetails.stats ?? [],
    lineups: persistedDetails.lineups ?? null,
    lastUpdateAt: persistedDetails.updatedAt ? new Date(persistedDetails.updatedAt).getTime() : 0,
  } : null;

  const started =
    ["LIVE", "FINISHED", "SUSPENDED"].includes(String(match.status)) ||
    (match.status === "SCHEDULED" &&
      new Date(match.kickoffAt).getTime() <= Date.now());

  const locked = isPredictionLocked(match);

  let visiblePredictions: any[] = [];
  let userRows: any[] = [];
  const distribution = new Map<string, number>();

  // Presence can be shown before kickoff, but exact scores and score
  // distributions stay hidden until the prediction lock is active.
  const predictionClubId = clubId || viewerClubId;
  if (includePredictions) {
    const predictions = await db
      .collection<any>("predictions")
      .find(
        { matchId, userId: { $ne: "guest" } },
        { projection: { userId: 1, homeGoals: 1, awayGoals: 1 } },
      )
      .toArray();

    visiblePredictions = predictions;
    if (predictionClubId && predictions.length) {
      // Group visibility is based on the users' active membership, not on
      // predictionScores. Live matches do not have scores yet, and older
      // scores may not have a historical club snapshot.
      const predictionUserIds = [
        ...new Set(predictions.map((prediction) => String(prediction.userId))),
      ];
      const memberships = await db
        .collection<any>("clubMemberships")
        .find(
          { clubId: predictionClubId, userId: { $in: predictionUserIds }, leftAt: null },
          { projection: { userId: 1 } },
        )
        .toArray();
      const groupUserIds = new Set(
        memberships.map((membership) => String(membership.userId)),
      );
      visiblePredictions = predictions.filter((prediction) =>
        groupUserIds.has(String(prediction.userId)),
      );
    }

    const scoreRows = await db
      .collection<any>("predictionScores")
      .find({
        matchId,
        ...(predictionClubId
          ? { userId: { $in: visiblePredictions.map((prediction) => String(prediction.userId)) } }
          : {}),
      }, {
        projection: { userId: 1, clubIdAtLock: 1, points: 1 },
      })
      .toArray();
    const scoreByUser = new Map(scoreRows.map((score) => [score.userId, score]));
    const ids = visiblePredictions
      .map((prediction) => prediction.userId)
      .filter((id: string) => ObjectId.isValid(id))
      .map((id: string) => new ObjectId(id));
    const users = ids.length
      ? await db
          .collection<any>("users")
          .find(
            { _id: { $in: ids } },
            { projection: { username: 1, avatarUrl: 1 } },
          )
          .toArray()
      : [];
    const names = new Map(users.map((user) => [String(user._id), user]));

    if (locked) {
      for (const prediction of visiblePredictions) {
        const key = `${prediction.homeGoals}-${prediction.awayGoals}`;
        distribution.set(key, (distribution.get(key) ?? 0) + 1);
      }
    }
    const championId = await getDefendingChampionUserId(db);
    userRows = visiblePredictions.map((prediction) => {
      const score = scoreByUser.get(prediction.userId);
      return {
        userId: prediction.userId,
        username: names.get(prediction.userId)?.username ?? "LowBlock Player",
        avatarUrl: names.get(prediction.userId)?.avatarUrl ?? null,
        isDefendingChampion: prediction.userId === championId,
        submitted: true,
        hasPrediction: true,
        homeGoals: locked ? prediction.homeGoals : null,
        awayGoals: locked ? prediction.awayGoals : null,
        points: locked ? Number(score?.points ?? 0) : null,
      };
    });
  }

  const latestHomeGoals = liveDetails?.score?.home ?? match.homeGoals;
  const latestAwayGoals = liveDetails?.score?.away ?? match.awayGoals;
  const latestHomePenaltyGoals = liveDetails?.score?.penalties?.home ?? match.homePenaltyGoals ?? match.homeScore?.penalties ?? null;
  const latestAwayPenaltyGoals = liveDetails?.score?.penalties?.away ?? match.awayPenaltyGoals ?? match.awayScore?.penalties ?? null;
  const latestStatus = liveDetails?.score?.status ?? match.status;
  const latestElapsed = liveDetails?.score?.elapsed ?? match.elapsed;

  const homeLogo = match.homeTeam?.centralTeamId ? `/api/team-logo/${match.homeTeam.centralTeamId}` : match.homeTeam?.logoUrl || null;
  const awayLogo = match.awayTeam?.centralTeamId ? `/api/team-logo/${match.awayTeam.centralTeamId}` : match.awayTeam?.logoUrl || null;
  const homeTeamColors = match.homeTeam?.teamColors || match.rawApiResponse?.homeTeam?.teamColors || null;
  const awayTeamColors = match.awayTeam?.teamColors || match.rawApiResponse?.awayTeam?.teamColors || null;

  return NextResponse.json({
    match: {
      id: match.providerMatchId || matchId,
      providerMatchId: match.providerMatchId || matchId,
      provider: match.provider,
      homeTeam: {
        ...match.homeTeam,
        logo: homeLogo,
        logoUrl: homeLogo,
        teamColors: homeTeamColors,
      },
      awayTeam: {
        ...match.awayTeam,
        logo: awayLogo,
        logoUrl: awayLogo,
        teamColors: awayTeamColors,
      },
      homeGoals: latestHomeGoals,
      awayGoals: latestAwayGoals,
      homePenaltyGoals: latestHomePenaltyGoals,
      awayPenaltyGoals: latestAwayPenaltyGoals,
      leagueCode: match.leagueCode,
      matchday: match.matchday,
      status: latestStatus,
      elapsed: latestElapsed ?? null,
      kickoffAt: new Date(match.kickoffAt).toISOString(),
    },
    locked,
    started,
    liveDetails,
    total: visiblePredictions.length,
    averagePoints: userRows.length
      ? userRows.reduce((sum, row) => sum + Number(row.points ?? 0), 0) /
        userRows.length
      : 0,
    distribution: [...distribution.entries()]
      .map(([score, count]) => ({ score, count }))
      .sort((a, b) => b.count - a.count),
    users: userRows,
    predictionsLoaded: includePredictions,
    intelligenceEnabled: matchIntelligenceRolloutEnabled(viewer, Number(process.env.MATCH_INTELLIGENCE_ROLLOUT_PERCENT ?? 0), process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW === "true"),
  });
}
