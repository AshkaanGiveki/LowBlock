import type { Db } from "mongodb";
import { ObjectId } from "mongodb";
import { calculatePredictionScore } from "@/lib/scoring/calculatePredictionScore";
import { getCanonicalLeaderboard, getLeaderboardSummary } from "@/lib/domain/leaderboards";
import { currentUserId } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { appScheduleDateKey, appLocalDateTimeToUtc, providerWeekDateKeys, appMatchesPageBounds } from "@/lib/football/scheduleWindow";
import { getLeague } from "@/lib/football/leagues";
import { H2H_STRENGTH_VERSION } from "@/lib/domain/h2hTeamStrength";
import { refreshH2HTeamRatings } from "@/lib/domain/h2hRatingEngine";
import { ensureH2HIndexes } from "@/lib/db/mongo";
import { centralTeamLogo } from "@/lib/football/centralTeams";
import { publishH2HSlateOnce } from "@/lib/domain/h2hSlateLock";
import ratingsData from "@/data/h2h-team-ratings-review.json";

export const H2H_TOURNAMENT_WEIGHTS: Record<string, number> = {
  UCL: 1.20, GB1: 1.18, ES1: 1.16, IT1: 1.14, L1: 1.12, UEL: 1.12, WC_U17: 1.08,
  FR1: 1.10, SA1: 1.08, ACLE: 1.08, TR1: 1.07, NATIONS: 1.07,
  GB2: 1.05, IR1: 1.04, FRIENDLY: 1.00,
};

// Super League does not exclude supported competitions. This deprecated export
// remains empty for compatibility with older callers and persisted jobs.
export const H2H_EXCLUDED_LEAGUE_CODES = new Set<string>();

type RatingRow = { teamId?: string; centralTeamId?: string; rating: number };
const ratings = new Map<string, number>(
  (ratingsData.teams as RatingRow[]).flatMap((row) => {
    const id = row.centralTeamId ?? row.teamId;
    return id && Number.isFinite(row.rating) ? [[String(id), row.rating] as const] : [];
  }),
);

export type H2HWeek = { key: string; start: Date; end: Date };
export type H2HFixture = {
  matchId: string;
  kickoffAt: Date;
  score: number;
  leagueCode: string;
  homeTeam: any;
  awayTeam: any;
  homeRating: number;
  awayRating: number;
  tournamentWeight: number;
  ratingVersion: string;
  selectionReason: string;
};
export type H2HSlate = {
  matchday: number;
  sourceDate: string;
  fixtureIds: string[];
  fixtures: H2HFixture[];
  firstKickoffAt: Date;
  goldDeadline: Date;
};

export type H2HPairing = { playerA: string; playerB: string };

/** One opponent per player per slate, with Seed 1 vs Seed 2 in the final slate. */
export function buildH2HPairings(playerIds: string[], roundIndex: number): H2HPairing[] {
  const ids = playerIds.map(String);
  if (ids.length < 2 || ids.length % 2 !== 0) return [];
  const rotating = ids.slice(1);
  const shift = ((roundIndex % rotating.length) + rotating.length) % rotating.length;
  const order = [ids[0], ...rotating.slice(rotating.length - shift), ...rotating.slice(0, rotating.length - shift)];
  const pairings: H2HPairing[] = [];
  for (let index = 0; index < order.length / 2; index++)
    pairings.push({ playerA: order[index], playerB: order[order.length - 1 - index] });
  return pairings;
}

export function isH2HEnabled() { return env.H2H_ENABLED; }

const H2H_VOID_STATUSES = new Set([
  "VOID",
  "CANCELLED",
  "CANCELED",
  "POSTPONED",
  "ABANDONED",
]);

/** A fixture is resolved for H2H when it has a score or is terminal without one. */
export function isH2HFixtureResolved(match: any): boolean {
  if (!match) return false;
  if (match.homeGoals != null && match.awayGoals != null) return true;
  return H2H_VOID_STATUSES.has(String(match.status ?? "").toUpperCase());
}

export function getH2HWeek(now = new Date(), offset = 0): H2HWeek {
  const local = new Date(`${appScheduleDateKey(now)}T00:00:00.000Z`);
  local.setUTCDate(local.getUTCDate() + offset * 7);
  const daysSinceFriday = (local.getUTCDay() + 2) % 7;
  local.setUTCDate(local.getUTCDate() - daysSinceFriday);
  const key = local.toISOString().slice(0, 10);
  const nextWeekDate = new Date(local);
  nextWeekDate.setUTCDate(nextWeekDate.getUTCDate() + 7);
  const start = appLocalDateTimeToUtc(key, 12);
  const end = appLocalDateTimeToUtc(nextWeekDate.toISOString().slice(0, 10), 12);
  return { key, start, end };
}
function kickoff(value: unknown) {
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function h2hTeamRating(
  match: any,
  side: "home" | "away",
  ratingMap: Map<string, number>,
): number {
  const team = match[side + "Team"];
  const id = String(team?.centralTeamId ?? team?.teamId ?? "");
  const rating = id ? ratingMap.get(id) : undefined;
  if (rating !== undefined && Number.isFinite(rating) && rating > 0) return rating;
  // An uncoefficiented team contributes zero. It is still eligible when its
  // opponent has a coefficient, but two unknown teams must not enter the slate.
  return 0;
}

/** Every supported tournament has a coefficient; unspecified tournaments default to 1. */
export function effectiveH2HTournamentWeight(code: string): number {
  const configured = H2H_TOURNAMENT_WEIGHTS[String(code).toUpperCase()];
  return Number.isFinite(configured) && configured > 0 ? configured : 1;
}

/** Super League score = tournament coefficient × (home coefficient + away coefficient). */
export function scoreH2HFixture(match: any, ratingMap: Map<string, number> = ratings): number | null {
  const home = h2hTeamRating(match, "home", ratingMap);
  const away = h2hTeamRating(match, "away", ratingMap);
  if (!Number.isFinite(home) || !Number.isFinite(away) || home + away <= 0) return null;
  return Math.round(effectiveH2HTournamentWeight(String(match.leagueCode ?? "")) * (home + away) * 100) / 100;
}

// New product-facing names. The H2H aliases remain temporarily so old jobs
// and persisted records continue to work without a destructive migration.
export const SUPER_LEAGUE_TOURNAMENT_COEFFICIENTS = H2H_TOURNAMENT_WEIGHTS;
export const scoreSuperLeagueFixture = scoreH2HFixture;\nexport const effectiveSuperLeagueTournamentCoefficient = effectiveH2HTournamentWeight;

function selectable(match: any, week: H2HWeek, ratingMap: Map<string, number>) {
  const date = kickoff(match.kickoffAt);
  const status = String(match.status ?? "").toUpperCase();
  return Boolean(
    Boolean(getLeague(String(match.leagueCode ?? ""))) &&
    date && date >= week.start && date < week.end &&
      status === "SCHEDULED" && !match.duplicateOf &&
      scoreH2HFixture(match, ratingMap) !== null,
  );
}

export function buildH2HSlates(matches: any[], week: H2HWeek, ratingMap: Map<string, number> = ratings): H2HSlate[] {
  const candidates = matches
    .filter((match) => !match.duplicateOf && selectable(match, week, ratingMap))
    .map((match) => ({
      match,
      date: kickoff(match.kickoffAt)!,
      score: scoreH2HFixture(match, ratingMap)!,
      id: String(match.providerMatchId),
    }))
    .filter((row, index, rows) => rows.findIndex((other) => other.id === row.id) === index)
    .sort((a, b) => a.date.getTime() - b.date.getTime() || b.score - a.score || a.id.localeCompare(b.id));
  const sourceDates = providerWeekDateKeys(week.start);
  const byDay = Array.from({ length: 7 }, () => [] as typeof candidates);
  for (const row of candidates) {
    const index = sourceDates.indexOf(appScheduleDateKey(row.date));
    if (index >= 0) byDay[index].push(row);
  }
  const slates: H2HSlate[] = [];
  for (let matchday = 1; matchday <= 7; matchday++) {
    const dayCandidates = byDay[matchday - 1];
    if (dayCandidates.length < 4) return [];
    const sourceDay = sourceDates[matchday - 1];
    const chosen = [...dayCandidates]
      .sort((a, b) => b.score - a.score || a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id))
      .slice(0, 5);
    chosen.sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
    const firstKickoffAt = chosen[0].date;
    slates.push({
      matchday,
      sourceDate: sourceDay,
      fixtureIds: chosen.map((row) => row.id),
      fixtures: chosen.map((row) => ({
        matchId: row.id,
        kickoffAt: row.date,
        score: row.score,
        leagueCode: String(row.match.leagueCode),
        homeTeam: row.match.homeTeam,
        awayTeam: row.match.awayTeam,
        homeRating: h2hTeamRating(row.match, "home", ratingMap),
        awayRating: h2hTeamRating(row.match, "away", ratingMap),
        tournamentWeight: effectiveH2HTournamentWeight(String(row.match.leagueCode)),
        ratingVersion: H2H_STRENGTH_VERSION,
      selectionReason: "top-five-super-league-scores-for-source-date",
      })),
      firstKickoffAt,
      goldDeadline: firstKickoffAt,
    });
  }
  return slates.length === 7 && slates.every((slate) => slate.fixtures.length >= 4) ? slates : [];
}

async function memberIds(db: Db, clubId: string) {
  const members = await db.collection<any>("clubMemberships")
    .find({ clubId, leftAt: null }, { projection: { userId: 1 } }).toArray();
  return members.map((member) => String(member.userId));
}

async function loadCentralH2HRatings(db: Db) {
  const rows = await db.collection<any>("centralTeams").find({ h2hRating: { $gte: 1, $lte: 100 } }, { projection: { centralTeamId: 1, h2hRating: 1 } }).toArray();
  return new Map(rows.map((row) => [String(row.centralTeamId), Number(row.h2hRating)]));
}

async function hasCompleteWeeklyDiscovery(db: Db, week: H2HWeek) {
  const dates = providerWeekDateKeys(week.start);
  return Boolean(await db.collection<any>("sportsApiDiscoveryManifests").findOne({ kind: "weekly", dates, status: "COMPLETE" }));
}

async function eligibleUsers(db: Db, ids: string[], weekKey: string) {
  const objectIds = ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const users = await db.collection<any>("users").find({ _id: { $in: objectIds } }, {
    projection: { h2hOptOut: 1, h2hOptOutEffectiveWeekKey: 1 },
  }).toArray();
  const byId = new Map(users.map((user) => [String(user._id), user]));
  return ids.filter((id) => {
    const user = byId.get(id);
    return !(user?.h2hOptOut === true && String(user.h2hOptOutEffectiveWeekKey ?? "") <= weekKey);
  });
}

export async function selectH2HPlayers(db: Db, clubId: string, week: H2HWeek) {
  const ids = await eligibleUsers(db, await memberIds(db, clubId), week.key);
  const previous = getH2HWeek(week.start, -1);
  const previousLeague = await db.collection<any>("h2hLeagues").findOne(
    { clubId, weekKey: previous.key, groupNumber: 1, status: "COMPLETED" },
    { projection: { winnerUserId: 1 } },
  );
  const idSet = new Set(ids);
  let rows = await getCanonicalLeaderboard(db, { clubId, weekly: true, weeklyOffset: 1 }, Math.max(100, ids.length));
  // Older score rows may not contain clubIdAtLock. In that case the club
  // scoped query is empty even though the same members are present globally.
  // Filter the canonical global weekly leaderboard by current eligibility.
  if (!rows.length) {
    const globalRows = await getCanonicalLeaderboard(db, { weekly: true, weeklyOffset: 1 }, 100);
    rows = globalRows.filter((row) => idSet.has(row.userId));
  }
  const picked: string[] = [];
  if (previousLeague?.winnerUserId && idSet.has(String(previousLeague.winnerUserId))) picked.push(String(previousLeague.winnerUserId));
  for (const row of rows) if (idSet.has(row.userId) && !picked.includes(row.userId)) picked.push(row.userId);
  for (const id of ids) if (!picked.includes(id)) picked.push(id);
  return picked.slice(0, 8);
}

export async function createH2HLeague(db: Db, clubId: string, week: H2HWeek) {
  if (!isH2HEnabled()) return null;
  const existing = await db.collection<any>("h2hLeagues").findOne({ clubId, weekKey: week.key, groupNumber: 1 });
  if (existing) return null;
  // A league can be created before future provider dates are published.
  const players = await selectH2HPlayers(db, clubId, week);
  if (players.length < 8) return null;
  const now = new Date();
  const doc = {
    clubId, weekKey: week.key, startsAt: week.start, endsAt: week.end, groupNumber: 1,
    players, slates: [], status: "ACTIVE", winnerUserId: null, cancelledReason: null,
    createdAt: now, updatedAt: now,
  };
  await db.collection("h2hLeagues").insertOne(doc);
  const created = await db.collection<any>("h2hLeagues").findOne({ clubId, weekKey: week.key, groupNumber: 1 });
  if (created) await materializeH2HLeague(db, created);
  return created;
}

export async function materializeH2HLeague(db: Db, league: any) {
  const now = new Date();
  await db.collection("h2hWeeks").updateOne(
    { weekKey: league.weekKey },
    { $set: { weekKey: league.weekKey, startsAt: league.startsAt, endsAt: league.endsAt, status: "ACTIVE", selectedFixtureCount: league.slates.reduce((n: number, s: H2HSlate) => n + s.fixtures.length, 0), updatedAt: now }, $setOnInsert: { createdAt: now, scheduleVersion: 1 } },
    { upsert: true },
  );
  const week = await db.collection<any>("h2hWeeks").findOne({ weekKey: league.weekKey });
  if (!week) return;
  for (const [index, userId] of league.players.map(String).entries()) {
    await db.collection("h2hLeagueMembers").updateOne({ leagueId: league._id, userId }, { $set: { leagueId: league._id, weekId: week._id, clubId: league.clubId, weekKey: league.weekKey, groupNumber: league.groupNumber, userId, selectionReason: index === 0 && league.groupNumber === 1 ? "PREVIOUS_H2H_WINNER_OR_CLUB_LEADERBOARD" : "CLUB_LEADERBOARD_OR_NEXT_ELIGIBLE", createdAt: now }, $setOnInsert: { joinedAt: now } }, { upsert: true });
  }
  for (const slate of league.slates as H2HSlate[]) for (const fixture of slate.fixtures) {
    await db.collection("h2hSlateFixtures").updateOne({ weekId: week._id, matchId: fixture.matchId }, { $set: { weekId: week._id, leagueId: league._id, matchday: slate.matchday, matchId: fixture.matchId, kickoffAt: fixture.kickoffAt, score: fixture.score, leagueCode: fixture.leagueCode, homeCentralTeamId: fixture.homeTeam?.centralTeamId ?? null, awayCentralTeamId: fixture.awayTeam?.centralTeamId ?? null, homeRating: fixture.homeRating, awayRating: fixture.awayRating, tournamentWeight: fixture.tournamentWeight, ratingVersion: fixture.ratingVersion, selectionReason: fixture.selectionReason, updatedAt: now }, $setOnInsert: { createdAt: now } }, { upsert: true });
  }
  await db.collection("h2hAuditEvents").updateOne({ eventKey: `SCHEDULE_CREATED:${league._id}` }, { $setOnInsert: { eventKey: `SCHEDULE_CREATED:${league._id}`, leagueId: league._id, type: "SCHEDULE_CREATED", createdAt: now, fixtureCount: league.slates.reduce((n: number, s: H2HSlate) => n + s.fixtures.length, 0) } }, { upsert: true });
  for (const userId of league.players.map(String)) await db.collection("notificationDeliveries").updateOne({ userId, matchId: `H2H:${league._id}`, channel: "IN_APP", type: "H2H_ROSTER_PUBLISHED" }, { $setOnInsert: { userId, matchId: `H2H:${league._id}`, type: "H2H_ROSTER_PUBLISHED", leagueId: league._id, channel: "IN_APP", status: "PENDING", createdAt: now } }, { upsert: true });
}

export async function ensureCurrentH2HLeagues(db: Db, options: { batchIndex?: number; batchSize?: number; sourceDate?: string } = {}) {
  if (!isH2HEnabled()) return { enabled: false, created: 0 };
  await ensureH2HIndexes();
  // All entry points (nightly worker, admin sync, GitHub recovery) must
  // select with the same calibrated ratings, rather than a stale static file.
  await refreshH2HTeamRatings(db);
  const week = getH2HWeek();
  // At the beginning of a new H2H week, finish the previous week's leagues.
  await settleH2HLeagues(db, getH2HWeek(new Date(), -1).key);
  const batchIndex = Math.max(0, options.batchIndex ?? 0);
  const batchSize = Math.max(1, options.batchSize ?? 5);
  const sourceDate = options.sourceDate;
  const dailySlate = sourceDate
    ? buildH2HDailySlate(
        await db.collection<any>("matches").find({ kickoffAt: { $gte: week.start, $lt: week.end } }).toArray(),
        week,
        sourceDate,
        await loadCentralH2HRatings(db),
      )
    : null;
  const totalClubs = await db.collection<any>("clubs").countDocuments({ state: "ACTIVE" });
  const clubs = await db.collection<any>("clubs").find({ state: "ACTIVE" }, { projection: { _id: 1 } }).sort({ _id: 1 }).skip(batchIndex * batchSize).limit(batchSize).toArray();
  let created = 0;
  for (const club of clubs) {
    const clubId = String(club._id);
    const existingPrimary = await db.collection<any>("h2hLeagues").findOne({ clubId, weekKey: week.key, groupNumber: 1 });
    // An explicitly suspended round must remain suspended for the rest of the week.
    // Do not add slates, materialize fixtures, or create additional groups for it.
    if (existingPrimary?.status === "INACTIVE") continue;
    const primary = existingPrimary ?? await createH2HLeague(db, clubId, week);
    if (primary && dailySlate) {
      // Published fixtures, gold selections and predictions are immutable.
      // Telegram Sync now, GitHub sync and nightly recovery may only APPEND
      // a not-yet-published matchday. The atomic guard covers concurrent jobs.
      const publication = await publishH2HSlateOnce(db, primary, dailySlate);
      primary.slates = publication.league.slates;
      if (publication.action === "ALREADY_PUBLISHED") {
        console.info(JSON.stringify({
          type: "lowblock.h2h.slate_locked",
          weekKey: week.key, sourceDate, matchday: dailySlate.matchday,
          leagueId: String(primary._id),
        }));
      }
    }
    if (primary) await materializeH2HLeague(db, primary);
    if (primary) created++;
    // Larger Clubs get additional independent eight-player groups. The primary
    // group retains the previous H2H winner + Club-leaderboard qualification;
    // subsequent groups use the next eligible Club members.
    const allIds = await eligibleUsers(db, await memberIds(db, clubId), week.key);
    const primaryIds = new Set<string>(primary?.players?.map(String) ?? []);
    let rows = await getCanonicalLeaderboard(db, { clubId, weekly: true, weeklyOffset: 1 }, Math.max(100, allIds.length));
    if (!rows.length) {
      const globalRows = await getCanonicalLeaderboard(db, { weekly: true, weeklyOffset: 1 }, 100);
      rows = globalRows.filter((row) => allIds.includes(row.userId));
    }
    const ordered = [...rows.map((row) => row.userId), ...allIds].filter((id, index, list) => allIds.includes(id) && !primaryIds.has(id) && list.indexOf(id) === index);
    for (let offset = 0, groupNumber = 2; offset + 8 <= ordered.length; offset += 8, groupNumber++) {
      if (await db.collection("h2hLeagues").findOne({ clubId, weekKey: week.key, groupNumber })) continue;
      const players = ordered.slice(offset, offset + 8);
      const slates = dailySlate ? [dailySlate] : [];
      const result = await db.collection("h2hLeagues").insertOne({ clubId, weekKey: week.key, startsAt: week.start, endsAt: week.end, groupNumber, players, slates, status: "ACTIVE", winnerUserId: null, cancelledReason: null, createdAt: new Date(), updatedAt: new Date() });
      await materializeH2HLeague(db, { _id: result.insertedId, clubId, weekKey: week.key, startsAt: week.start, endsAt: week.end, groupNumber, players, slates });
      created++;
    }
  }
  const hasMore = (batchIndex + 1) * batchSize < totalClubs;
  let refreshed: { updated: number } | null = null;
  if (!hasMore) refreshed = await refreshActiveH2HResults(db, week.key);
  if (!hasMore) {
    const weekLeagues = await db.collection<any>("h2hLeagues").countDocuments({ weekKey: week.key });
    if (!weekLeagues) await db.collection("h2hWeeks").updateOne({ weekKey: week.key }, { $set: { weekKey: week.key, startsAt: week.start, endsAt: week.end, status: "CANCELLED", cancelledReason: "NO_VALID_EIGHT_PLAYER_LEAGUE_OR_SCHEDULE", updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  }
  return { enabled: true, created, weekKey: week.key, batchIndex, batchSize, processedClubs: clubs.length, totalClubs, hasMore, refreshed };
}

/** Select the daily Super League slate from every supported fixture for a provider date. */
export function buildH2HDailySlate(matches: any[], week: H2HWeek, sourceDate: string, ratingMap: Map<string, number> = ratings): H2HSlate | null {
  const matchday = providerWeekDateKeys(week.start).indexOf(sourceDate) + 1;
  if (matchday < 1) return null;
  const minimumLeadTime = Date.now() + 45 * 60 * 1000;
  const visible = appMatchesPageBounds();
  const candidates = matches
    .filter((match) => selectable(match, week, ratingMap))
    .filter((match) => kickoff(match.kickoffAt)!.getTime() >= minimumLeadTime)
    .filter((match) => kickoff(match.kickoffAt)! >= visible.start && kickoff(match.kickoffAt)! < visible.end)
    .filter((match) => appScheduleDateKey(kickoff(match.kickoffAt)!) === sourceDate)
    .map((match) => ({ match, date: kickoff(match.kickoffAt)!, score: scoreH2HFixture(match, ratingMap)!, id: String(match.providerMatchId) }))
    .filter((row, index, rows) => rows.findIndex((other) => other.id === row.id) === index)
    .sort((a, b) => b.score - a.score || a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
  // Never publish the accidental two-match slate that previously became
  // immutable before the provider had delivered five viable fixtures.
  if (candidates.length < 5) return null;
  const chosen = candidates.slice(0, 5).sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
  const firstKickoffAt = chosen[0].date;
  return {
    matchday, sourceDate, fixtureIds: chosen.map((row) => row.id),
    fixtures: chosen.map((row) => ({
      matchId: row.id, kickoffAt: row.date, score: row.score, leagueCode: String(row.match.leagueCode),
      homeTeam: row.match.homeTeam, awayTeam: row.match.awayTeam,
      homeRating: h2hTeamRating(row.match, "home", ratingMap),
      awayRating: h2hTeamRating(row.match, "away", ratingMap),
      tournamentWeight: effectiveH2HTournamentWeight(String(row.match.leagueCode)),
      ratingVersion: H2H_STRENGTH_VERSION, selectionReason: "top-five-super-league-scores-for-fetched-date",
    })),
    firstKickoffAt, goldDeadline: firstKickoffAt,
  };
}

export async function settleH2HLeagues(db: Db, weekKey = getH2HWeek().key) {
  const leagues = await db.collection<any>("h2hLeagues").find({ weekKey, status: "ACTIVE" }).toArray();
  let completed = 0;
  for (const league of leagues) {
    const refreshed = await refreshH2HLeagueResults(db, league);
    const standings = refreshed.standings;
    if (new Date() < new Date(league.endsAt)) continue;
    const winner = standings[0];
    if (winner) await db.collection("h2hRewards").updateOne({ leagueId: league._id, userId: winner.userId, rewardType: "PREVIOUS_H2H_WINNER" }, { $set: { leagueId: league._id, userId: winner.userId, rewardType: "PREVIOUS_H2H_WINNER", rank: 1, createdAt: new Date() }, $setOnInsert: { ticketId: new ObjectId().toHexString() } }, { upsert: true });
    await db.collection("h2hLeagues").updateOne({ _id: league._id, status: "ACTIVE" }, { $set: { status: "COMPLETED", winnerUserId: winner?.userId ?? null, completedAt: new Date(), updatedAt: new Date() } });
    await db.collection("h2hAuditEvents").updateOne({ eventKey: `SETTLED:${league._id}` }, { $setOnInsert: { eventKey: `SETTLED:${league._id}`, leagueId: league._id, type: "LEAGUE_COMPLETED", createdAt: new Date(), winnerUserId: winner?.userId ?? null } }, { upsert: true });
    completed++;
  }
  return { weekKey, completed };
}

/** Rebuild the persisted H2H rows for one active league after new results arrive. */
export async function refreshH2HLeagueResults(db: Db, league: any) {
  const standings = await calculateH2HStandings(db, league);
  const fixtureIds = league.slates.flatMap((slate: H2HSlate) => slate.fixtureIds);
  const matches = await db.collection<any>("matches").find({ providerMatchId: { $in: fixtureIds } }, { projection: { providerMatchId: 1, status: 1, homeGoals: 1, awayGoals: 1 } }).toArray();
  const byMatch = new Map(matches.map((match) => [String(match.providerMatchId), match]));
  const completedSlates = (league.slates as H2HSlate[]).filter((slate) => slate.fixtureIds.every((matchId) => isH2HFixtureResolved(byMatch.get(matchId))));
  const now = new Date();
  const validPlayerIds: string[] = Array.from(new Set<string>((league.players ?? []).map((id: any) => String(id)).filter((id: string) => id && id !== "undefined" && id !== "null")));
  const completedMatchdays = completedSlates.map((slate) => Number(slate.matchday));
  const expectedPairKeys = completedSlates.flatMap((slate) =>
    buildH2HPairings(validPlayerIds, Number(slate.matchday) - 1).map((pairing) => `${pairing.playerA}:${pairing.playerB}`),
  );
  // Result rows are derived data. Remove stale weeks and malformed pairings
  // before rebuilding, so old undefined participant rows cannot survive.
  await db.collection("h2hMatchResults").deleteMany({
    leagueId: league._id,
    $or: [
      { matchday: { $nin: completedMatchdays } },
      { playerPair: { $nin: expectedPairKeys } },
      { playerA: { $nin: validPlayerIds } },
      { playerB: { $nin: validPlayerIds } },
    ],
  });
  await db.collection("h2hStandings").deleteMany({ leagueId: league._id });
  if (standings.length) {
    const played = completedSlates.length;
    await db.collection("h2hStandings").insertMany(standings.map((row: any) => ({ ...row, leagueId: league._id, played, totalSlatePoints: row.predictionPoints, normalizedAveragePoints: played ? row.predictionPoints / played : 0, scoreDifference: row.wins - row.losses, exactPredictions: 0, goldSelections: 0, goldWins: 0, qualificationStatus: row.rank <= 7 ? "QUALIFIED" : "NOT_QUALIFIED", createdAt: now, updatedAt: now })));
    const operations = [] as any[];
    for (const slate of completedSlates) for (const pairing of buildH2HPairings(league.players.map(String), slate.matchday - 1)) {
      const a = standings.find((row: any) => row.userId === pairing.playerA);
      const b = standings.find((row: any) => row.userId === pairing.playerB);
      if (!a || !b || !validPlayerIds.includes(String(a.userId)) || !validPlayerIds.includes(String(b.userId))) continue;
      const as = a.slateScores?.[String(slate.matchday)] ?? 0;
      const bs = b.slateScores?.[String(slate.matchday)] ?? 0;
      operations.push({ updateOne: { filter: { leagueId: league._id, matchday: slate.matchday, playerPair: `${a.userId}:${b.userId}` }, update: { $set: { leagueId: league._id, matchday: slate.matchday, playerPair: `${a.userId}:${b.userId}`, playerA: a.userId, playerB: b.userId, scoreA: as, scoreB: bs, winnerUserId: as === bs ? null : as > bs ? a.userId : b.userId, status: "FINAL", updatedAt: now }, $setOnInsert: { createdAt: now } }, upsert: true } });
    }
    if (operations.length) await db.collection("h2hMatchResults").bulkWrite(operations);
  }
  return { standings, played: completedSlates.length };
}

/** Refresh active and recently completed league results after nightly sync. */
export async function refreshActiveH2HResults(db: Db, weekKey = getH2HWeek().key) {
  const leagues = await db.collection<any>("h2hLeagues")
    .find({ weekKey, status: { $in: ["ACTIVE", "COMPLETED"] } })
    .toArray();
  for (const league of leagues) await refreshH2HLeagueResults(db, league);
  return { updated: leagues.length, weekKey };
}

export async function calculateH2HStandings(db: Db, league: any) {
  const ids: string[] = league.players.map((id: any) => String(id));
  const fixtureIds = league.slates.flatMap((slate: H2HSlate) => slate.fixtureIds);
  const [matches, predictions, gold] = await Promise.all([
    db.collection<any>("matches").find({ providerMatchId: { $in: fixtureIds } }).toArray(),
    db.collection<any>("predictions").find({ userId: { $in: ids }, matchId: { $in: fixtureIds } }).toArray(),
    db.collection<any>("h2hGoldPicks").find({ leagueId: league._id }).toArray(),
  ]);
  const byMatch = new Map(matches.map((match) => [String(match.providerMatchId), match]));
  const byPrediction = new Map(predictions.map((prediction) => [`${prediction.userId}:${prediction.matchId}`, prediction]));
  const byGold = new Set(gold.map((pick) => `${pick.userId}:${pick.matchday}:${pick.matchId}`));
  type Standing = { userId: string; h2hPoints: number; wins: number; draws: number; losses: number; predictionPoints: number; globalRank?: number };
  const totals = new Map<string, Standing & { slateScores: Record<string, number> }>(ids.map((id: string) => [id, { userId: id, h2hPoints: 0, wins: 0, draws: 0, losses: 0, predictionPoints: 0, slateScores: {} }]));
  const globalRankByUser = new Map<string, number>(ids.map((id: string) => [id, Number.MAX_SAFE_INTEGER]));
  const matchesCollection = db.collection<any>("matches");
  if (typeof matchesCollection.findOne === "function") {
    const [latestSeason, seasonRows] = await Promise.all([
      matchesCollection.findOne({}, { sort: { seasonStartYear: -1 }, projection: { seasonStartYear: 1 } }),
      db.collection<any>("leaderboardStats")
        .find({ scope: /^SEASON:/ }, { projection: { scope: 1 } })
        .toArray(),
    ]);
    const seasonStartYear = Number(latestSeason?.seasonStartYear ?? new Date().getUTCFullYear());
    const scope = `SEASON:${seasonStartYear}`;
    const rankedScopeExists = seasonRows.some((row) => row.scope === scope);
    const ordered = rankedScopeExists
      ? await db.collection<any>("leaderboardStats")
          .find({ scope }, { projection: { userId: 1, points: 1, exact: 1, correctOutcome: 1, globalPoints: 1, earliestPredictionAt: 1, predictions: 1 } })
          .sort({ points: -1, exact: -1, correctOutcome: -1, globalPoints: -1, earliestPredictionAt: 1, predictions: -1, userId: 1 })
          .toArray()
      : [];
    const rankedUsers = new Set<string>();
    ordered.forEach((row, index) => {
      const id = String(row.userId);
      globalRankByUser.set(id, index + 1);
      rankedUsers.add(id);
    });
    const missing = ids.filter((id) => !rankedUsers.has(id));
    if (missing.length) {
      const fallbacks = await Promise.all(missing.map((id) => getLeaderboardSummary(db, id, { seasonStartYear })));
      fallbacks.forEach((row, index) => { if (row) globalRankByUser.set(missing[index], Number(row.rank)); });
    }
  }
  for (const slate of league.slates as H2HSlate[]) {
    const slateMatches = slate.fixtureIds.map((matchId) => byMatch.get(matchId)).filter(Boolean);
    const completedMatches = slateMatches.filter((match: any) => match.homeGoals != null && match.awayGoals != null);
    if (!completedMatches.length) continue;
    const slateComplete = slate.fixtureIds.every((matchId) => isH2HFixtureResolved(byMatch.get(matchId)));
    const slateScores = new Map<string, number>();
    for (const id of ids) {
      let score = 0;
      for (const matchId of slate.fixtureIds) {
        const match = byMatch.get(matchId);
        const prediction = byPrediction.get(`${id}:${matchId}`);
        if (!match || !prediction || match.homeGoals == null || match.awayGoals == null) continue;
        const points = calculatePredictionScore(prediction.homeGoals, prediction.awayGoals, match.homeGoals, match.awayGoals).points;
        score += points * (byGold.has(`${id}:${slate.matchday}:${matchId}`) ? 2 : 1);
      }
      slateScores.set(id, score);
      totals.get(id)!.slateScores[String(slate.matchday)] = score;
      totals.get(id)!.predictionPoints += score;
    }
    // Do not award the slate-level H2H result until every fixture in that
    // slate is final; prediction points still accumulate match by match.
    if (!slateComplete) continue;
    for (const pairing of buildH2HPairings(ids, slate.matchday - 1)) {
      const a = totals.get(pairing.playerA)!, b = totals.get(pairing.playerB)!;
      const as = slateScores.get(a.userId)!, bs = slateScores.get(b.userId)!;
      if (as > bs) { a.h2hPoints += 3; a.wins++; b.losses++; }
      else if (bs > as) { b.h2hPoints += 3; b.wins++; a.losses++; }
      else { a.h2hPoints++; b.h2hPoints++; a.draws++; b.draws++; }
    }
  }
  return [...totals.values()].map((row) => ({ ...row, globalRank: globalRankByUser.get(row.userId) ?? Number.MAX_SAFE_INTEGER })).sort((a, b) => b.h2hPoints - a.h2hPoints || b.predictionPoints - a.predictionPoints || a.globalRank - b.globalRank || a.userId.localeCompare(b.userId)).map((row, index) => ({ ...row, rank: index + 1 }));
}

export async function getViewerH2HTodayMatch(db: Db, userId: string, now = new Date()) {
  const week = getH2HWeek(now);
  const league = await db.collection<any>("h2hLeagues").findOne({ weekKey: week.key, players: userId, status: "ACTIVE" }, { projection: { _id: 1, players: 1, slates: 1 } });
  if (!league) return null;

  const today = appScheduleDateKey(now);
  const slate = (league.slates ?? []).find((item: any) =>
    appScheduleDateKey(new Date(item.firstKickoffAt)) === today,
  );
  if (!slate) return null;

  const pairing = buildH2HPairings((league.players ?? []).map(String), Number(slate.matchday) - 1).find((item) => item.playerA === String(userId) || item.playerB === String(userId));
  if (!pairing) return null;
  const opponentId = pairing.playerA === String(userId) ? pairing.playerB : pairing.playerA;
  const users = await db.collection<any>("users").find({ _id: { $in: [userId, opponentId].filter(ObjectId.isValid).map((id) => new ObjectId(id)) } }, { projection: { username: 1, avatarUrl: 1 } }).toArray();
  const byId = new Map(users.map((user) => [String(user._id), user]));
  const player = byId.get(String(userId));
  const opponent = byId.get(opponentId);

  return {
    leagueId: String(league._id),
    matchday: Number(slate.matchday),
    startsAt: new Date(slate.firstKickoffAt).toISOString(),
    player: { userId: String(userId), username: player?.username ?? "LowBlock Player", avatarUrl: player?.avatarUrl ?? null },
    opponent: { userId: opponentId, username: opponent?.username ?? "LowBlock Player", avatarUrl: opponent?.avatarUrl ?? null },
  };
}

export async function publicH2HLeague(db: Db, league: any, viewerId: string) {
  const standingsRequest = calculateH2HStandings(db, league);
  const usersRequest = db.collection<any>("users").find({ _id: { $in: league.players.filter(ObjectId.isValid).map((id: string) => new ObjectId(id)) } }, { projection: { username: 1, avatarUrl: 1 } }).toArray();
  const fixtureIds = league.slates.flatMap((slate: H2HSlate) => slate.fixtureIds);
  const [standings, users, predictions, revealed, matchRows, goldPicks] = await Promise.all([
    standingsRequest,
    usersRequest,
    db.collection<any>("predictions").find({ userId: viewerId, matchId: { $in: fixtureIds } }, { projection: { matchId: 1, homeGoals: 1, awayGoals: 1 } }).toArray(),
    db.collection<any>("predictions").find({ userId: { $in: league.players }, matchId: { $in: fixtureIds } }, { projection: { userId: 1, matchId: 1, homeGoals: 1, awayGoals: 1 } }).toArray(),
    db.collection<any>("matches").find({ provider: "sportsapi", providerMatchId: { $in: fixtureIds } }, { projection: { providerMatchId: 1, status: 1, homeGoals: 1, awayGoals: 1 } }).toArray(),
    db.collection<any>("h2hGoldPicks").find({ leagueId: league._id }, { projection: { userId: 1, matchday: 1, matchId: 1 } }).toArray(),
  ]);
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const matchById = new Map(matchRows.map((match) => [String(match.providerMatchId), match]));
  const centralIds = [...new Set(league.slates.flatMap((slate: H2HSlate) => slate.fixtures.flatMap((fixture) => [fixture.homeTeam?.centralTeamId, fixture.awayTeam?.centralTeamId]).filter(Boolean)))];
  const centralRows = centralIds.length
    ? await db.collection<any>("centralTeams").find({ centralTeamId: { $in: centralIds } }, { projection: { centralTeamId: 1, "names.en": 1, "names.fa": 1, logoUrl: 1, providerIds: 1, isNational: 1 } }).toArray()
    : [];
  const centralLogos = new Map(centralRows.map((row) => [row.centralTeamId, centralTeamLogo(row)]));
  const centralNames = new Map(centralRows.map((row) => [row.centralTeamId, row.names ?? {}]));
  const canonicalTeam = (team: any) => {
    const names = centralNames.get(team?.centralTeamId);
    return { ...team, name: names?.en || team?.name, faName: names?.fa || team?.faName };
  };
  const playerById = new Map(league.players.map((id: string) => [String(id), { userId: String(id), username: userById.get(String(id))?.username ?? "LowBlock Player", avatarUrl: userById.get(String(id))?.avatarUrl ?? null }]));
  const predictionByKey = new Map(predictions.map((prediction: any) => [`${viewerId}:${String(prediction.matchId)}`, prediction]));
  for (const prediction of revealed) predictionByKey.set(`${String(prediction.userId)}:${String(prediction.matchId)}`, prediction);
  const goldByPlayerSlate = new Map(goldPicks.map((pick: any) => [`${String(pick.userId)}:${Number(pick.matchday)}`, String(pick.matchId)]));
  const h2hMatches = league.slates.map((slate: H2HSlate) => ({
    matchday: slate.matchday,
    pairings: buildH2HPairings(league.players.map(String), slate.matchday - 1).map((pairing) => {
      const fixtureDetails = slate.fixtures.map((fixture) => {
        const match = matchById.get(String(fixture.matchId));
        const finished = ["FINISHED", "FT", "AET", "PEN"].includes(String(match?.status ?? "").toUpperCase()) || (match?.homeGoals != null && match?.awayGoals != null);
        let aPrediction = predictionByKey.get(`${pairing.playerA}:${fixture.matchId}`);
        let bPrediction = predictionByKey.get(`${pairing.playerB}:${fixture.matchId}`);
        const aHasPrediction = Boolean(aPrediction);
        const bHasPrediction = Boolean(bPrediction);
        if (!aPrediction) aPrediction = { noPrediction: true };
        if (!bPrediction) bPrediction = { noPrediction: true };
        // Reveal submitted picks when the fixture starts, not only after it is
        // completed. A player's own pick remains visible before kickoff.
        const started = new Date() >= new Date(fixture.kickoffAt);
        const aVisiblePrediction = started || pairing.playerA === viewerId ? aPrediction : aHasPrediction ? null : aPrediction;
        const bVisiblePrediction = started || pairing.playerB === viewerId ? bPrediction : bHasPrediction ? null : bPrediction;
        const scoreFor = (prediction: any, playerId: string) => {
          if (!finished) return { points: 0, category: "NO_PREDICTION" as const };
          const score = calculatePredictionScore(prediction?.homeGoals ?? null, prediction?.awayGoals ?? null, match?.homeGoals ?? null, match?.awayGoals ?? null);
          const gold = goldByPlayerSlate.get(`${playerId}:${slate.matchday}`) === fixture.matchId;
          return { ...score, points: score.points * (gold ? 2 : 1) };
        };
        const homeLogo = centralLogos.get(fixture.homeTeam?.centralTeamId) || fixture.homeTeam?.logoUrl || null;
        const awayLogo = centralLogos.get(fixture.awayTeam?.centralTeamId) || fixture.awayTeam?.logoUrl || null;
        return { ...fixture, homeTeam: { ...canonicalTeam(fixture.homeTeam), logo: homeLogo, logoUrl: homeLogo }, awayTeam: { ...canonicalTeam(fixture.awayTeam), logo: awayLogo, logoUrl: awayLogo }, status: match?.status ?? "SCHEDULED", homeGoals: match?.homeGoals ?? null, awayGoals: match?.awayGoals ?? null, isResolved: isH2HFixtureResolved(match), isGold: { playerA: goldByPlayerSlate.get(`${pairing.playerA}:${slate.matchday}`) === fixture.matchId, playerB: goldByPlayerSlate.get(`${pairing.playerB}:${slate.matchday}`) === fixture.matchId }, hasPrediction: { playerA: aHasPrediction, playerB: bHasPrediction }, predictions: { playerA: aVisiblePrediction, playerB: bVisiblePrediction }, scores: { playerA: scoreFor(aPrediction, pairing.playerA), playerB: scoreFor(bPrediction, pairing.playerB) } };
      });
      const scoreA = fixtureDetails.reduce((sum, fixture) => sum + fixture.scores.playerA.points, 0);
      const scoreB = fixtureDetails.reduce((sum, fixture) => sum + fixture.scores.playerB.points, 0);
      return { playerA: playerById.get(pairing.playerA), playerB: playerById.get(pairing.playerB), scoreA, scoreB, winner: scoreA === scoreB ? null : scoreA > scoreB ? pairing.playerA : pairing.playerB, fixtures: fixtureDetails };
    }),
  }));
  const goldBySlate = new Map(goldPicks.filter((pick: any) => String(pick.userId) === viewerId).map((pick: any) => [Number(pick.matchday), String(pick.matchId)]));
  return {
    id: String(league._id), clubId: league.clubId, weekKey: league.weekKey, startsAt: league.startsAt, endsAt: league.endsAt, viewerId,
    status: league.status,
    players: league.players.map((id: string) => ({ userId: id, username: userById.get(id)?.username ?? "LowBlock Player", avatarUrl: userById.get(id)?.avatarUrl ?? null })),
    standings: standings.map(({ slateScores: _slateScores, ...row }: any) => ({ ...row, username: userById.get(row.userId)?.username ?? "LowBlock Player", avatarUrl: userById.get(row.userId)?.avatarUrl ?? null })),
    h2hMatches,
    slates: league.slates.map((slate: H2HSlate) => ({ ...slate, sourceDate: slate.sourceDate || (kickoff(slate.firstKickoffAt) ? appScheduleDateKey(kickoff(slate.firstKickoffAt)!) : providerWeekDateKeys(new Date(league.startsAt))[slate.matchday - 1]), fixtures: slate.fixtures.map((fixture) => { const homeLogo = centralLogos.get(fixture.homeTeam?.centralTeamId) || fixture.homeTeam?.logoUrl || null; const awayLogo = centralLogos.get(fixture.awayTeam?.centralTeamId) || fixture.awayTeam?.logoUrl || null; return { ...fixture, homeTeam: { ...canonicalTeam(fixture.homeTeam), logo: homeLogo, logoUrl: homeLogo }, awayTeam: { ...canonicalTeam(fixture.awayTeam), logo: awayLogo, logoUrl: awayLogo }, kickoffAt: fixture.kickoffAt, prediction: predictions.find((p) => String(p.matchId) === fixture.matchId) ?? null, opponentPredictions: new Date() >= new Date(fixture.kickoffAt) ? revealed.filter((p) => String(p.matchId) === fixture.matchId && String(p.userId) !== viewerId) : [], isGold: goldBySlate.get(slate.matchday) === fixture.matchId }; }) })),
  };
}

// New product-facing aliases. Existing H2H exports remain for backward compatibility.
export const ensureCurrentSuperLeagueLeagues = ensureCurrentH2HLeagues;
export const settleSuperLeagueLeagues = settleH2HLeagues;
export const refreshActiveSuperLeagueResults = refreshActiveH2HResults;
