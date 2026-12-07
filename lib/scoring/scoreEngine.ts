import { ObjectId } from "mongodb";
import { getDb, withMongoTransaction } from "@/lib/db/mongo";
import { calculatePredictionScore } from "@/lib/scoring/calculatePredictionScore";
import { hasScoredPredictionChanged } from "@/lib/scoring/scoreChanges";
import {
  createLockSnapshot,
  isPredictionLocked,
  SCORING_VERSION,
} from "@/lib/domain/predictionLock";
import { grantAutomaticAwards } from "@/lib/awards/service";
import {
  DEFAULT_CLUB_LEAGUE_CODES,
  getLeague,
  isGlobalCompetition,
  isFeaturedFixture,
} from "@/lib/football/leagues";
import { writeRankSnapshots } from "@/lib/domain/rankSnapshots";
import { publishLeaderboardSnapshots } from "@/lib/domain/leaderboardPublisher";

type Match = {
  _id?: unknown;
  providerMatchId: string;
  leagueCode: string;
  seasonStartYear: number;
  matchday: number;
  roundId?: string | null;
  status: string;
  kickoffAt: Date;
  homeGoals: number | null;
  awayGoals: number | null;
  homeTeam: { name: string };
  awayTeam: { name: string };
};
type Prediction = {
  _id?: unknown;
  userId: string;
  matchId: string;
  homeGoals: number;
  awayGoals: number;
  createdAt?: Date;
};

// Kept for the existing Club views. Low Block awards use the canonical leaderboard below.
async function rebuildRoundWinners(
  db: Awaited<ReturnType<typeof getDb>>,
  affectedMatchIds?: string[],
) {
  let filter: any = { status: "FINAL" };
  if (affectedMatchIds) {
    if (!affectedMatchIds.length) return 0;
    const matches = await db.collection<any>("matches").find(
      { providerMatchId: { $in: affectedMatchIds } },
      { projection: { leagueCode: 1, seasonStartYear: 1, matchday: 1 } },
    ).toArray();
    const unique = new Map<string, any>();
    for (const match of matches) {
      const number = Number(match.matchday);
      const year = Number(match.seasonStartYear);
      if (!match.leagueCode || !Number.isFinite(number) || !Number.isFinite(year)) continue;
      unique.set(`${match.leagueCode}:${year}:${number}`, {
        leagueCode: match.leagueCode, seasonId: String(year), number,
      });
    }
    if (!unique.size) return 0;
    filter = { status: "FINAL", $or: [...unique.values()] };
  }
  const rounds = await db
    .collection<any>("rounds")
    .find(filter)
    .toArray();
  for (const round of rounds) {
    const rows = await db
      .collection<any>("predictionScores")
      .aggregate([
        {
          $match: {
            leagueCode: round.leagueCode,
            seasonStartYear: Number(round.seasonId),
            matchday: round.number,
          },
        },
        {
          $group: {
            _id: { userId: "$userId", clubId: "$clubIdAtLock" },
            points: { $sum: "$points" },
            exact: { $sum: { $cond: ["$exactScore", 1, 0] } },
            predictions: { $sum: 1 },
          },
        },
        { $sort: { points: -1, exact: -1, predictions: -1, "_id.userId": 1 } },
      ])
      .toArray();
    await db.collection("roundWinners").deleteMany({ roundId: round.id });
    const scopes = new Map<string, any>();
    for (const row of rows) {
      const clubId = row._id.clubId ?? null;
      if (!clubId && !isGlobalCompetition(round.leagueCode)) continue;
      const key = clubId ?? "GLOBAL";
      if (!scopes.has(key)) scopes.set(key, row);
    }
    if (scopes.size)
      await db
        .collection("roundWinners")
        .insertMany(
          [...scopes.values()].map((row) => ({
            roundId: round.id,
            userId: String(row._id.userId),
            clubId: row._id.clubId ?? null,
            points: Number(row.points ?? 0),
            exact: Number(row.exact ?? 0),
            predictions: Number(row.predictions ?? 0),
            createdAt: new Date(),
          })),
        );
  }
  return rounds.length;
}

/**
 * The only write path for prediction scores. It is safe to run repeatedly:
 * each score is replaced for the same prediction/match and stats are rebuilt
 * from the canonical score rows rather than incremented.
 */
export async function runScoreEngine(
  options: { rebuildLeaderboards?: boolean; matchIds?: string[] } = {},
) {
  const rebuildLeaderboards = options.rebuildLeaderboards ?? true;
  const requestedMatchIds = [
    ...new Set((options.matchIds ?? []).map(String).filter(Boolean)),
  ];
  const db = await getDb();
  // An explicitly empty match batch means no work. Without this guard an
  // empty recent-sync batch would accidentally rescore the entire database.
  if (options.matchIds && requestedMatchIds.length === 0)
    return {
      matches: 0,
      scores: 0,
      leaderboards: 0,
      touchedUsers: [] as string[],
      updatedMatchIds: [] as string[],
      awards: null,
    };
  const matches = await db
    .collection<Match>("matches")
    .find({
      provider: { $in: ["football-api", "sportsapi"] },
      status: "FINISHED",
      $or: [{ provider: "football-api" }, { provider: "sportsapi", resultSource: "rest", resultVerifiedAt: { $type: "date" } }],
      homeGoals: { $ne: null },
      awayGoals: { $ne: null },
      ...(requestedMatchIds.length
        ? { providerMatchId: { $in: requestedMatchIds } }
        : {}),
    })
    .toArray();
  if (!matches.length)
    return {
      matches: 0,
      scores: 0,
      leaderboards: 0,
      touchedUsers: [] as string[],
      updatedMatchIds: [] as string[],
      awards: rebuildLeaderboards ? await grantAutomaticAwards(db) : null,
    };
  const byMatch = new Map(
    matches.map((match) => [match.providerMatchId, match]),
  );
  // Keep the provider-match lookup bounded. A single large `$in` query can
  // exceed the database connection/socket budget when the season contains a
  // large number of finished fixtures, causing the score pass to abort before
  // any leaderboard rows are rebuilt. Chunking makes the run retryable and
  // prevents a few older matches from being silently left unscored.
  const predictions: Prediction[] = [];
  const matchIds = matches.map((match) => match.providerMatchId);
  for (let index = 0; index < matchIds.length; index += 100) {
    const batch = await db
      .collection<Prediction>("predictions")
      .find({
        matchId: { $in: matchIds.slice(index, index + 100) },
        userId: { $ne: "guest" },
      })
      .toArray();
    predictions.push(...batch);
  }
  const now = new Date();
  const predictionIds = predictions.map((prediction) => String(prediction._id ?? `${prediction.userId}:${prediction.matchId}`));
  const existingSnapshots: any[] = [];
  for (let index = 0; index < predictionIds.length; index += 100) {
    const batch = await db
      .collection<any>("predictionLockSnapshots")
      .find({ predictionId: { $in: predictionIds.slice(index, index + 100) } })
      .toArray();
    existingSnapshots.push(...batch);
  }
  const existingByPredictionId = new Map(existingSnapshots.map((snapshot) => [String(snapshot.predictionId), snapshot]));
  const snapshots = new Map<
    string,
    Awaited<ReturnType<typeof createLockSnapshot>>
  >();
  for (const prediction of predictions) {
    if (!isPredictionLocked(byMatch.get(prediction.matchId)!)) continue;
    const predictionId = String(prediction._id ?? `${prediction.userId}:${prediction.matchId}`);
    const snapshot = existingByPredictionId.get(predictionId);
    // Scoring must remain bounded even when old predictions predate lock
    // snapshots. Missing historical snapshots are treated as no-club scores;
    // creating them one-by-one here can block the entire scoring transaction.
    if (snapshot)
      snapshots.set(`${prediction.userId}:${prediction.matchId}`, snapshot);
  }
  const clubIds = [
    ...new Set(
      [...snapshots.values()]
        .map((snapshot) => snapshot.clubIdAtLock)
        .filter(Boolean) as string[],
    ),
  ];
  const clubs = clubIds.length
    ? await db
        .collection<any>("clubs")
        .find(
          {
            _id: {
              $in: clubIds
                .filter(ObjectId.isValid)
                .map((id) => new ObjectId(id)),
            },
          },
          { projection: { leaderboardCompetitionCodes: 1 } },
        )
        .toArray()
    : [];
  const clubCompetitionCodes = new Map(
    clubs.map((club) => [
      String(club._id),
      Array.isArray(club.leaderboardCompetitionCodes)
        ? club.leaderboardCompetitionCodes
        : DEFAULT_CLUB_LEAGUE_CODES,
    ]),
  );
  // The normal nightly run sees the same finished fixtures for several days.
  // Only write a score when its stored result/eligibility actually changed.
  // Explicit full rebuilds retain the original all-predictions behavior.
  const previousScores = new Map<string, any>();
  if (!rebuildLeaderboards) {
    for (let index = 0; index < matchIds.length; index += 100) {
      const rows = await db.collection<any>("predictionScores")
        .find(
          { matchId: { $in: matchIds.slice(index, index + 100) } },
          { projection: {
            userId: 1, matchId: 1, points: 1, category: 1,
            actualHomeGoals: 1, actualAwayGoals: 1, globalEligible: 1,
            clubIdAtLock: 1, seasonStartYear: 1, leagueCode: 1,
            matchday: 1, kickoffAt: 1, scoringVersion: 1,
            roundId: 1, predictionCreatedAt: 1,
            predictedHomeGoals: 1, predictedAwayGoals: 1,
          } },
        ).toArray();
      for (const row of rows)
        previousScores.set(`${String(row.userId)}:${String(row.matchId)}`, row);
    }
  }
  const scoredPredictions = rebuildLeaderboards ? predictions : predictions.filter((prediction) => {
    const match = byMatch.get(prediction.matchId)!;
    const prior = previousScores.get(`${prediction.userId}:${prediction.matchId}`);
    if (!prior) return true;
    const score = calculatePredictionScore(
      prediction.homeGoals, prediction.awayGoals, match.homeGoals, match.awayGoals,
    );
    const globalEligible = isGlobalCompetition(match.leagueCode) &&
      (getLeague(match.leagueCode)?.kind !== "INTERNATIONAL" ||
        match.leagueCode === "NATIONS" ||
        isFeaturedFixture(match.leagueCode, match.homeTeam.name, match.awayTeam.name));
    const lockedClub = snapshots.get(`${prediction.userId}:${prediction.matchId}`)?.clubIdAtLock ?? null;
    return hasScoredPredictionChanged(prior, {
      scoringVersion: SCORING_VERSION,
      points: score.points,
      category: score.category,
      predictedHomeGoals: prediction.homeGoals,
      predictedAwayGoals: prediction.awayGoals,
      actualHomeGoals: match.homeGoals,
      actualAwayGoals: match.awayGoals,
      globalEligible,
      clubIdAtLock: lockedClub,
      leagueCode: match.leagueCode,
      seasonStartYear: match.seasonStartYear,
      matchday: match.matchday,
      roundId: match.roundId ?? null,
      kickoffAt: match.kickoffAt,
      predictionCreatedAt: prediction.createdAt ?? null,
    });
  });
  const updatedMatchIds = [...new Set(scoredPredictions.map((prediction) => prediction.matchId))];
  // Tournament, membership, year, or global-eligibility corrections affect
  // the *old* as well as the new ranking. Trigger a full publication rather
  // than leaving obsolete totals in a former scope.
  const structuralRebuildRequired = !rebuildLeaderboards && scoredPredictions.some((prediction) => {
    const previous = previousScores.get(`${prediction.userId}:${prediction.matchId}`);
    if (!previous) return false;
    const match = byMatch.get(prediction.matchId)!;
    const currentGlobal = isGlobalCompetition(match.leagueCode) &&
      (getLeague(match.leagueCode)?.kind !== "INTERNATIONAL" ||
        match.leagueCode === "NATIONS" ||
        isFeaturedFixture(match.leagueCode, match.homeTeam.name, match.awayTeam.name));
    const currentClub = snapshots.get(`${prediction.userId}:${prediction.matchId}`)?.clubIdAtLock ?? null;
    return previous.leagueCode !== match.leagueCode ||
      Number(previous.seasonStartYear) !== match.seasonStartYear ||
      Boolean(previous.globalEligible) !== currentGlobal ||
      String(previous.clubIdAtLock ?? "") !== String(currentClub ?? "");
  });
  // Most nightly syncs find unchanged finished results. Avoid opening a
  // transaction or constructing aggregate maps when there are no score deltas.
  if (!rebuildLeaderboards && scoredPredictions.length === 0)
    return {
      matches: matches.length,
      scores: 0,
      leaderboards: 0,
      touchedUsers: [] as string[],
      updatedMatchIds: [] as string[],
      awards: null,
    };
  const scoreOps = scoredPredictions.map((prediction) => {
    const match = byMatch.get(prediction.matchId)!;
    const globalEligible =
      isGlobalCompetition(match.leagueCode) &&
      (getLeague(match.leagueCode)?.kind !== "INTERNATIONAL" ||
        match.leagueCode === "NATIONS" ||
        isFeaturedFixture(match.leagueCode, match.homeTeam.name, match.awayTeam.name));
    const score = calculatePredictionScore(
      prediction.homeGoals,
      prediction.awayGoals,
      match.homeGoals,
      match.awayGoals,
    );
    const snapshot = snapshots.get(
      `${prediction.userId}:${prediction.matchId}`,
    );
    return {
      updateOne: {
        filter: { userId: prediction.userId, matchId: prediction.matchId },
        update: {
          $set: {
            predictionId: String(
              prediction._id ?? `${prediction.userId}:${prediction.matchId}`,
            ),
            fixtureId: match.providerMatchId,
            matchId: match.providerMatchId,
            userId: prediction.userId,
            leagueCode: match.leagueCode,
            seasonId: String(match.seasonStartYear),
            seasonStartYear: match.seasonStartYear,
            roundId: match.roundId ?? null,
            matchday: match.matchday,
            kickoffAt: match.kickoffAt,
            points: score.points,
            category: score.category,
            exactScore: score.category === "EXACT_SCORE",
            correctOutcome: [
              "EXACT_SCORE",
              "CORRECT_GOAL_DIFFERENCE",
              "CORRECT_OUTCOME",
            ].includes(score.category),
            predictedHomeGoals: prediction.homeGoals,
            predictedAwayGoals: prediction.awayGoals,
            actualHomeGoals: match.homeGoals,
            actualAwayGoals: match.awayGoals,
            predictionCreatedAt: prediction.createdAt ?? null,
            globalEligible,
            clubIdAtLock: snapshot?.clubIdAtLock ?? null,
            scoringVersion: SCORING_VERSION,
            calculatedAt: now,
            updatedAt: now,
          },
          $setOnInsert: { createdAt: now },
        },
        upsert: true,
      },
    };
  });
  const aggregates = new Map<
    string,
    {
      userId: string;
      scope: string;
      points: number;
      predictions: number;
      exact: number;
      correctOutcome: number;
      earliestPredictionAt?: Date;
    }
  >();
  for (const prediction of scoredPredictions) {
    const match = byMatch.get(prediction.matchId)!;
    const globalEligible =
      isGlobalCompetition(match.leagueCode) &&
      (getLeague(match.leagueCode)?.kind !== "INTERNATIONAL" ||
        match.leagueCode === "NATIONS" ||
        isFeaturedFixture(match.leagueCode, match.homeTeam.name, match.awayTeam.name));
    const score = calculatePredictionScore(
      prediction.homeGoals,
      prediction.awayGoals,
      match.homeGoals,
      match.awayGoals,
    );
    const snapshot = snapshots.get(
      `${prediction.userId}:${prediction.matchId}`,
    );
    const scopes = [
      `LEAGUE:${match.leagueCode}:${match.seasonStartYear}`,
      `ROUND:${match.leagueCode}:${match.seasonStartYear}:${match.matchday}`,
      `SEASON:${match.seasonStartYear}`,
    ];
    if (globalEligible)
      scopes.push("GLOBAL");
    if (
      snapshot?.clubIdAtLock &&
      match.leagueCode !== "ACLE" &&
      (
        clubCompetitionCodes.get(snapshot.clubIdAtLock) ??
        DEFAULT_CLUB_LEAGUE_CODES
      ).includes(match.leagueCode)
    )
      scopes.push(
        `CLUB:${snapshot.clubIdAtLock}:OVERALL:${match.seasonStartYear}`,
        `CLUB:${snapshot.clubIdAtLock}:LEAGUE:${match.leagueCode}:${match.seasonStartYear}`,
        `CLUB:${snapshot.clubIdAtLock}:ROUND:${match.leagueCode}:${match.seasonStartYear}:${match.matchday}`,
      );
    for (const scope of scopes) {
      const key = `${prediction.userId}:${scope}`;
      const row = aggregates.get(key) ?? {
        userId: prediction.userId,
        scope,
        points: 0,
        predictions: 0,
        exact: 0,
        correctOutcome: 0,
      };
      row.points += score.points;
      row.predictions++;
      row.exact += score.category === "EXACT_SCORE" ? 1 : 0;
      row.correctOutcome += [
        "EXACT_SCORE",
        "CORRECT_GOAL_DIFFERENCE",
        "CORRECT_OUTCOME",
      ].includes(score.category)
        ? 1
        : 0;
      if (
        prediction.createdAt &&
        (!row.earliestPredictionAt ||
          prediction.createdAt < row.earliestPredictionAt)
      )
        row.earliestPredictionAt = prediction.createdAt;
      aggregates.set(key, row);
    }
  }
  const touchedUsers = [
    ...new Set([...aggregates.values()].map((row) => row.userId)),
  ];
  const globalPoints = new Map(
    [...aggregates.values()]
      .filter((row) => row.scope === "GLOBAL")
      .map((row) => [row.userId, row.points]),
  );
  const statOps = [...aggregates.values()].map((row) => ({
    updateOne: {
      filter: { userId: row.userId, scope: row.scope },
      update: {
        $set: {
          ...row,
          globalPoints: globalPoints.get(row.userId) ?? 0,
          totalPoints: row.points,
          predictionCount: row.predictions,
          exactScores: row.exact,
          updatedAt: now,
        },
      },
      upsert: true,
    },
  }));
  // Scores and the materialized rows are one consistency unit. This prevents a
  // correction from exposing new scores with old leaderboard totals (or vice
  // versa) during a sync or concurrent request.
  const chunks = <T,>(items: T[], size = 100) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
  await withMongoTransaction(async (transactionDb, session) => {
    for (const chunk of chunks(scoreOps)) await transactionDb.collection("predictionScores").bulkWrite(chunk, { ordered: false, session });
    if (rebuildLeaderboards && touchedUsers.length)
      await transactionDb
        .collection("leaderboardStats")
        .deleteMany({ userId: { $in: touchedUsers } }, { session });
    for (const chunk of rebuildLeaderboards ? chunks(statOps) : []) await transactionDb.collection("leaderboardStats").bulkWrite(chunk, { ordered: false, session });
    // A crash after scoring but before rebuilding standings must not lose the
    // update. Persist a retryable dirty queue in the SAME score transaction.
    if (!rebuildLeaderboards) {
      const dirtyOps = [
        ...(structuralRebuildRequired ? [{
          updateOne: {
            filter: { _id: "RECONCILE_ALL" },
            update: { $set: { kind: "ALL", updatedAt: now } },
            upsert: true,
          },
        }] : []),
        ...touchedUsers.map((userId) => ({
          updateOne: {
            filter: { _id: `USER:${userId}` },
            update: { $set: { kind: "USER", userId, updatedAt: now } },
            upsert: true,
          },
        })),
        ...updatedMatchIds.map((matchId) => ({
          updateOne: {
            filter: { _id: `MATCH:${matchId}` },
            update: { $set: { kind: "MATCH", matchId, updatedAt: now } },
            upsert: true,
          },
        })),
      ];
      for (const chunk of chunks(dirtyOps))
        await transactionDb.collection<any>("leaderboardRebuildQueue")
          .bulkWrite(chunk, { ordered: false, session });
    }
  });
  if (!rebuildLeaderboards)
    return {
      matches: matches.length,
      scores: scoreOps.length,
      leaderboards: 0,
      touchedUsers,
      updatedMatchIds,
      awards: null,
    };
  await writeRankSnapshots(
    db,
    [...aggregates.values()].map((row) => ({
      userId: row.userId,
      scope: row.scope,
      points: row.points,
      exact: row.exact,
      correctOutcome: row.correctOutcome,
      predictions: row.predictions,
    })),
    now,
  );
  const roundWinners = await rebuildRoundWinners(db);
  const awards = await grantAutomaticAwards(db);
  const publications = await publishLeaderboardSnapshots(db, { full: true });
  return {
    matches: matches.length,
    scores: scoreOps.length,
    leaderboards: aggregates.size,
    touchedUsers,
    updatedMatchIds,
    roundWinners,
    awards,
    publications,
  };
}

async function rebuildLeaderboardStatsForUsers(
  db: Awaited<ReturnType<typeof getDb>>,
  userIds: string[],
) {
  const ids = [...new Set(userIds.map(String).filter(Boolean))];
  if (!ids.length) return { leaderboards: 0, scoreRows: 0 };

  const scoreRows = await db
    .collection<any>("predictionScores")
    .find({ userId: { $in: ids } })
    .toArray();
  const clubIds = [
    ...new Set(
      scoreRows
        .map((row) => row.clubIdAtLock)
        .filter(Boolean)
        .map(String),
    ),
  ];
  const clubs = clubIds.length
    ? await db
        .collection<any>("clubs")
        .find(
          {
            _id: {
              $in: clubIds
                .filter(ObjectId.isValid)
                .map((id) => new ObjectId(id)),
            },
          },
          { projection: { leaderboardCompetitionCodes: 1 } },
        )
        .toArray()
    : [];
  const clubCompetitionCodes = new Map(
    clubs.map((club) => [
      String(club._id),
      Array.isArray(club.leaderboardCompetitionCodes)
        ? club.leaderboardCompetitionCodes
        : DEFAULT_CLUB_LEAGUE_CODES,
    ]),
  );
  const aggregates = new Map<string, any>();
  for (const score of scoreRows) {
    const leagueCode = String(score.leagueCode ?? "");
    const seasonStartYear = Number(
      score.seasonStartYear ?? score.seasonId ?? 0,
    );
    const scopes = [
      `LEAGUE:${leagueCode}:${seasonStartYear}`,
      `ROUND:${leagueCode}:${seasonStartYear}:${Number(score.matchday ?? 0)}`,
      `SEASON:${seasonStartYear}`,
    ];
    if (score.globalEligible) scopes.push("GLOBAL");
    const clubId = score.clubIdAtLock ? String(score.clubIdAtLock) : null;
    if (
      clubId &&
      leagueCode !== "ACLE" &&
      (
        clubCompetitionCodes.get(clubId) ?? DEFAULT_CLUB_LEAGUE_CODES
      ).includes(leagueCode)
    ) {
      scopes.push(
        `CLUB:${clubId}:OVERALL:${seasonStartYear}`,
        `CLUB:${clubId}:LEAGUE:${leagueCode}:${seasonStartYear}`,
        `CLUB:${clubId}:ROUND:${leagueCode}:${seasonStartYear}:${Number(score.matchday ?? 0)}`,
      );
    }
    for (const scope of scopes) {
      const key = `${String(score.userId)}:${scope}`;
      const row = aggregates.get(key) ?? {
        userId: String(score.userId),
        scope,
        points: 0,
        predictions: 0,
        exact: 0,
        correctOutcome: 0,
        earliestPredictionAt: undefined,
      };
      row.points += Number(score.points ?? 0);
      row.predictions += 1;
      row.exact += score.exactScore ? 1 : 0;
      row.correctOutcome += score.correctOutcome ? 1 : 0;
      const predictionCreatedAt = score.predictionCreatedAt
        ? new Date(score.predictionCreatedAt)
        : null;
      if (
        predictionCreatedAt &&
        !Number.isNaN(predictionCreatedAt.getTime()) &&
        (!row.earliestPredictionAt ||
          predictionCreatedAt < row.earliestPredictionAt)
      )
        row.earliestPredictionAt = predictionCreatedAt;
      aggregates.set(key, row);
    }
  }
  const globalPoints = new Map(
    [...aggregates.values()]
      .filter((row) => row.scope === "GLOBAL")
      .map((row) => [row.userId, row.points]),
  );
  const now = new Date();
  const statOps = [...aggregates.values()].map((row) => ({
    updateOne: {
      filter: { userId: row.userId, scope: row.scope },
      update: {
        $set: {
          ...row,
          globalPoints: globalPoints.get(row.userId) ?? 0,
          totalPoints: row.points,
          predictionCount: row.predictions,
          exactScores: row.exact,
          updatedAt: now,
        },
      },
      upsert: true,
    },
  }));
  const chunks = <T,>(items: T[], size = 100) =>
    Array.from(
      { length: Math.ceil(items.length / size) },
      (_, index) => items.slice(index * size, (index + 1) * size),
    );
  await withMongoTransaction(async (transactionDb, session) => {
    await transactionDb
      .collection("leaderboardStats")
      .deleteMany({ userId: { $in: ids } }, { session });
    for (const chunk of chunks(statOps))
      await transactionDb
        .collection("leaderboardStats")
        .bulkWrite(chunk, { ordered: false, session });
  });
  await writeRankSnapshots(
    db,
    [...aggregates.values()].map((row) => ({
      userId: row.userId,
      scope: row.scope,
      points: row.points,
      exact: row.exact,
      correctOutcome: row.correctOutcome,
      predictions: row.predictions,
    })),
    now,
  );
  return { leaderboards: aggregates.size, scoreRows: scoreRows.length };
}

/**
 * Reverse previously credited scores when a provider explicitly changes a
 * finished fixture back to a non-final state. No provider request is made.
 * Old scopes are unknown after removal, so request a full publication rebuild
 * only when a real reversal has occurred.
 */
async function retractNonFinalScores(
  db: Awaited<ReturnType<typeof getDb>>,
  ids: string[],
) {
  const matchIds = [...new Set(ids.map(String).filter(Boolean))];
  if (!matchIds.length) return { retracted: 0, fixtures: 0 };
  const invalid = new Set<string>();
  for (let i = 0; i < matchIds.length; i += 100) {
    const matches = await db.collection<any>("matches").find(
      { providerMatchId: { $in: matchIds.slice(i, i + 100) } },
      { projection: { provider: 1, providerMatchId: 1, status: 1, homeGoals: 1, awayGoals: 1, resultSource: 1 } },
    ).toArray();
    for (const match of matches) {
      if ((match.provider === "sportsapi" && match.resultSource !== "rest") || match.status !== "FINISHED" ||
          match.homeGoals == null || match.awayGoals == null) {
        invalid.add(String(match.providerMatchId));
      }
    }
  }
  if (!invalid.size) return { retracted: 0, fixtures: 0 };
  const affectedRows = await db.collection<any>("predictionScores").find(
    { matchId: { $in: [...invalid] } },
    { projection: { userId: 1, matchId: 1 } },
  ).toArray();
  if (!affectedRows.length) return { retracted: 0, fixtures: 0 };
  const touchedUsers = [...new Set(affectedRows.map(row => String(row.userId)))];
  const touchedMatches = [...new Set(affectedRows.map(row => String(row.matchId)))];
  const updatedAt = new Date();
  await withMongoTransaction(async (transactionDb, session) => {
    await transactionDb.collection("predictionScores").deleteMany(
      { matchId: { $in: touchedMatches } }, { session },
    );
    const operations: any[] = [
      { updateOne: {
        filter: { _id: "RECONCILE_ALL" },
        update: { $set: { kind: "ALL", updatedAt } },
        upsert: true,
      } },
      ...touchedUsers.map(userId => ({ updateOne: {
        filter: { _id: `USER:${userId}` },
        update: { $set: { kind: "USER", userId, updatedAt } },
        upsert: true,
      } })),
      ...touchedMatches.map(matchId => ({ updateOne: {
        filter: { _id: `MATCH:${matchId}` },
        update: { $set: { kind: "MATCH", matchId, updatedAt } },
        upsert: true,
      } })),
    ];
    for (let i = 0; i < operations.length; i += 100) {
      await transactionDb.collection<any>("leaderboardRebuildQueue")
        .bulkWrite(operations.slice(i, i + 100), { ordered: false, session });
    }
  });
  console.info(JSON.stringify({
    type: "lowblock.scores_retracted",
    fixtures: touchedMatches.length,
    scoreRows: affectedRows.length,
  }));
  return { retracted: affectedRows.length, fixtures: touchedMatches.length };
}

export async function runLeaderboardEngine(
  options: {
    recentOnly?: boolean;
    batchIndex?: number;
    batchSize?: number;
    matchIds?: string[];
  } = {},
) {
  const targeted = Array.isArray(options.matchIds);
  if (!options.recentOnly && !targeted) return runScoreEngine({ rebuildLeaderboards: true });

  const db = await getDb();
  // Recovery is for newly finished fixtures, not every old fixture touched by
  // the weekly discovery refresh. Limiting by kickoff date keeps the cron
  // bounded and prevents a historical re-sync from creating dozens of jobs.
  const since = new Date(Date.now() - 3 * 86_400_000);
  const recentMatches = targeted
    ? [...new Set(options.matchIds!.map(String).filter(Boolean))].map(providerMatchId => ({ providerMatchId }))
    : await db
    .collection<any>("matches")
    .find(
      {
        provider: { $in: ["football-api", "sportsapi"] },
        kickoffAt: { $gte: since },
      },
      { projection: { providerMatchId: 1 } },
    )
    .sort({ kickoffAt: 1, providerMatchId: 1 })
    .limit(5000)
    .toArray();
  const batchSize = targeted ? Math.max(1, recentMatches.length) : Math.max(1, options.batchSize ?? 5);
  const batchIndex = targeted ? 0 : Math.max(0, options.batchIndex ?? 0);
  const batch = recentMatches.slice(
    batchIndex * batchSize,
    (batchIndex + 1) * batchSize,
  );
  const retractedRecent = await retractNonFinalScores(
    db, batch.map((match) => String(match.providerMatchId)),
  );
  const scored = await runScoreEngine({
    rebuildLeaderboards: false,
    matchIds: batch.map((match) => String(match.providerMatchId)),
  });

  // Bounded rolling audit of older results, using ONLY stored fixtures (no
  // additional provider quota). Catch older corrections that fall outside the
  // nightly three-day window without repeatedly rebuilding all history.
  const auditSize = Math.min(250, Math.max(1, Number(process.env.LEADERBOARD_AUDIT_BATCH_SIZE ?? 100) || 100));
  const auditCollection = db.collection<any>("leaderboardAuditState");
  // The worker can process many batches per sync job. Audit older fixtures
  // once per sync cycle, never once per small recent-results batch.
  const auditState = !targeted && batchIndex === 0
    ? await auditCollection.findOne({ _id: "historical" })
    : null;
  const auditFilter: any = {
    provider: { $in: ["football-api", "sportsapi"] },
    kickoffAt: { $lt: since },
  };
  if (auditState?.cursorKickoffAt && auditState?.cursorMatchId) {
    auditFilter.$or = [
      { kickoffAt: { $gt: auditState.cursorKickoffAt, $lt: since } },
      {
        kickoffAt: auditState.cursorKickoffAt,
        providerMatchId: { $gt: auditState.cursorMatchId },
      },
    ];
  }
  const auditQuery = (filter: any) =>
    db.collection<any>("matches")
      .find(filter, { projection: { providerMatchId: 1, kickoffAt: 1 } })
      .sort({ kickoffAt: 1, providerMatchId: 1 })
      .limit(auditSize)
      .toArray();
  let auditMatches = !targeted && batchIndex === 0 ? await auditQuery(auditFilter) : [];
  if (!auditMatches.length && auditState?.cursorKickoffAt)
    auditMatches = await auditQuery({
      provider: { $in: ["football-api", "sportsapi"] },
      kickoffAt: { $lt: since },
    });
  const retractedHistorical = await retractNonFinalScores(
    db, auditMatches.map((match) => String(match.providerMatchId)),
  );
  const audited = auditMatches.length
    ? await runScoreEngine({
        rebuildLeaderboards: false,
        matchIds: auditMatches.map((match) => String(match.providerMatchId)),
      })
    : { scores: 0 };
  // Retry pending work even when this run finds no changed results.
  const pending = await db.collection<any>("leaderboardRebuildQueue")
    .find({}, { projection: { kind: 1, userId: 1, matchId: 1, updatedAt: 1 } })
    .sort({ updatedAt: 1 })
    .limit(10000)
    .toArray();
  const pendingUsers = pending
    .filter((item) => item.kind === "USER" && item.userId)
    .map((item) => String(item.userId));
  const pendingMatches = pending
    .filter((item) => item.kind === "MATCH" && item.matchId)
    .map((item) => String(item.matchId));
  const fullPublicationRequired = pending.some((item) => item.kind === "ALL");
  if (pending.length === 10000) {
    const backlog = await db.collection("leaderboardRebuildQueue").countDocuments();
    if (backlog > pending.length)
      throw new Error("LEADERBOARD_REBUILD_BACKLOG: queue exceeds safe atomic publication batch");
  }
  const rebuilt = await rebuildLeaderboardStatsForUsers(db, pendingUsers);
  const publications = await publishLeaderboardSnapshots(db, {
    updatedMatchIds: pendingMatches,
    full: fullPublicationRequired,
  });
  // If a correction moved a fixture between tournaments/rounds, rebuild
  // both its former and current award scopes rather than only the new round.
  const roundWinners = await rebuildRoundWinners(
    db, fullPublicationRequired ? undefined : pendingMatches,
  );
  // Awards are idempotent in their own service and should follow complete
  // standings/round updates, not be recalculated on empty nightly passes.
  const awards = pendingMatches.length ? await grantAutomaticAwards(db) : null;
  // Delete only queue revisions that were processed. Concurrent scoring runs
  // can update the same queue item without losing the newer dirty marker.
  for (let index = 0; index < pending.length; index += 100) {
    const batch = pending.slice(index, index + 100);
    await db.collection<any>("leaderboardRebuildQueue").deleteMany({
      $or: batch.map((item) => ({ _id: item._id, updatedAt: item.updatedAt })),
    });
  }
  if (auditMatches.length) {
    const last = auditMatches[auditMatches.length - 1];
    await auditCollection.updateOne(
      { _id: "historical" },
      { $set: {
        cursorKickoffAt: last.kickoffAt,
        cursorMatchId: last.providerMatchId,
        auditedAt: new Date(),
        lastBatchCount: auditMatches.length,
      } },
      { upsert: true },
    );
  }
  return {
    ...scored,
    auditedMatches: auditMatches.length,
    auditScoreUpdates: audited.scores,
    retractedRecent,
    retractedHistorical,
    leaderboards: rebuilt.leaderboards,
    publications,
    pendingProcessed: pending.length,
    fullPublicationRequired,
    roundWinners,
    awards,
    recoveryMode: targeted ? "targeted-live-final" : "recent-three-days",
    batchIndex,
    batchSize,
    totalBatches: Math.ceil(recentMatches.length / batchSize),
    hasMore: (batchIndex + 1) * batchSize < recentMatches.length,
  };
}
