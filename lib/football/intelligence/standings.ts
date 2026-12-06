import { WOMENS_FIXTURE_MONGO_EXCLUSIONS } from "@/lib/football/fixtureEligibility";
import type { Db } from "mongodb";
import { COMPETITION_MAPPINGS } from "@/lib/football/competitionMapping";
import { getLeague } from "@/lib/football/leagues";
import { fetchSportsApi } from "@/lib/football/sportsapi/rest";
import { getSportsApiTournamentSeasons } from "@/lib/football/sportsapi/rest";

export type VerifiedStandingRow = {
  rank: number;
  team: { id: number; name: string; logoUrl: string | null };
  played: number;
  wins: number | null;
  draws: number | null;
  losses: number | null;
  points: number;
  goalsFor: number | null;
  goalsAgainst: number | null;
  goalDifference: number | null;
  form?: Array<"W" | "D" | "L">;
};

/**
 * The provider advertises /api/tournament/:tid/season/:sid/standings.
 * Schema is still account- and competition-dependent. Fail closed unless
 * rows are coherent; never invent table values or mark guesses as verified.
 */
export function parseProviderStandings(response: unknown): VerifiedStandingRow[] | null {
  if (!response || typeof response !== "object") return null;
  const envelope = response as any;
  if (envelope.success === false || envelope.error) return null;
  const root = envelope.data ?? envelope;
  const candidates = root?.standings ?? root?.data?.standings ?? root?.rows ?? root;
  const groups = Array.isArray(candidates) ? candidates : candidates?.rows;
  if (!Array.isArray(groups)) return null;
  const rows = groups.every((row: any) => row?.team?.id || row?.teamId)
    ? groups
    : (groups.find((group: any) => group?.type === "total" || group?.type === "overall") ?? groups[0])?.rows;
  if (!Array.isArray(rows) || rows.length < 4) return null;
  const normalized: VerifiedStandingRow[] = [];
  for (const row of rows) {
    const rank = Number(row.position ?? row.rank);
    const id = Number(row.team?.id ?? row.teamId);
    const points = Number(row.points);
    const played = Number(row.matchesPlayed ?? row.played ?? row.all?.played);
    const name = row.team?.name ?? row.teamName;
    if (!Number.isInteger(rank) || rank < 1 || !Number.isInteger(id) || id < 1 ||
        !Number.isFinite(points) || !Number.isInteger(played) || played < 0 ||
        typeof name !== "string" || !name.trim()) return null;
    const nullable = (value: unknown): number | null =>
      value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;
    normalized.push({
      rank, team: { id, name, logoUrl: row.team?.logoUrl ?? row.team?.logo ?? null },
      played, points,
      wins: nullable(row.wins ?? row.won ?? row.all?.win),
      draws: nullable(row.draws ?? row.drawn ?? row.all?.draw),
      losses: nullable(row.losses ?? row.lost ?? row.all?.lose),
      goalsFor: nullable(row.scoresFor ?? row.goalsFor ?? row.goals?.for),
      goalsAgainst: nullable(row.scoresAgainst ?? row.goalsAgainst ?? row.goals?.against),
      goalDifference: nullable(row.scoreDifference ?? row.goalDifference ?? row.goalDiff),
      form: Array.isArray(row.form)
        ? row.form.map((value: unknown) => String(value).toUpperCase()).filter((value: string): value is "W" | "D" | "L" => value === "W" || value === "D" || value === "L").slice(-5)
        : typeof row.form === "string"
          ? row.form.toUpperCase().split("").filter((value: string): value is "W" | "D" | "L" => value === "W" || value === "D" || value === "L").slice(-5)
          : undefined,
    });
  }
  if (new Set(normalized.map((row) => row.team.id)).size !== normalized.length ||
      new Set(normalized.map((row) => row.rank)).size !== normalized.length) return null;
  return normalized.sort((a, b) => a.rank - b.rank);
}

/**
 * Worker-only daily staging opt-in for every mapped competition represented
 * in the yesterday/today/tomorrow fixture window. No browser calls.
 * This stays disabled until the account's actual response is validated.
 */
export async function syncVerifiedSportsApiStandings(db: Db, now = new Date()) {
  if (process.env.SPORTSAPI_STANDINGS_SYNC_ENABLED !== "true" || process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW === "true" || !process.env.SPORTSAPI_API_KEY) {
    return { enabled: false, requests: 0, updated: 0 };
  }
  const today = now.toISOString().slice(0, 10);
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  const dayEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 2));
  const upcoming = await db.collection<any>("matches").find(
    {
      provider: "sportsapi",
      duplicateOf: { $exists: false }, rawApiResponse: { $exists: true }, $nor: [{ leagueCode: "TR_SC", "rawApiResponse.league.id": 207 }, ...WOMENS_FIXTURE_MONGO_EXCLUSIONS],
      kickoffAt: { $gte: dayStart, $lt: dayEnd },
    },
    { projection: { leagueCode: 1, seasonStartYear: 1 } },
  ).sort({ kickoffAt: 1 }).limit(500).toArray();
  const eligible = new Set(COMPETITION_MAPPINGS.map((entry) => entry.code));
  const byLeague = new Map<string, number>();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const tomorrowStart = new Date(todayStart.getTime() + 86_400_000);
  const yesterdayStart = new Date(todayStart.getTime() - 86_400_000);
  // Process competitions with fixtures today first. The provider returns a
  // large ranked tournament slate; an arbitrary Mongo limit previously meant
  // FR1/IT1 and domestic cups could be skipped before they were considered.
  const prioritized = upcoming.sort((a, b) => {
    const dayPriority = (value: any) => {
      const time = new Date(value?.kickoffAt ?? 0).getTime();
      return time >= todayStart.getTime() && time < tomorrowStart.getTime() ? 0
        : time >= yesterdayStart.getTime() && time < todayStart.getTime() ? 1 : 2;
    };
    return dayPriority(a) - dayPriority(b) || new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime();
  });
  for (const match of prioritized) {
    if (!eligible.has(match.leagueCode)) continue;
    const kickoff = match.kickoffAt ? new Date(match.kickoffAt) : null;
    const kickoffYear = kickoff && Number.isFinite(kickoff.getTime()) ? kickoff.getUTCFullYear() : null;
    // Imported match snapshots may omit seasonStartYear. European seasons
    // begin in July, so derive the season start from kickoff as a safe fallback.
    const derivedSeasonYear = kickoff == null || kickoffYear == null
      ? null
      : kickoff.getUTCMonth() >= 6 ? kickoffYear : kickoffYear - 1;
    const seasonYear = Number.isInteger(match.seasonStartYear) ? match.seasonStartYear : derivedSeasonYear;
    if (seasonYear != null) byLeague.set(match.leagueCode, seasonYear);
  }
  let requests = 0;
  let updated = 0;
  const updatedLeagues: string[] = [];
  const runs = db.collection<any>("standingsSyncRuns");
  for (const [leagueCode, seasonYear] of byLeague) {
    const mapping = COMPETITION_MAPPINGS.find((entry) => entry.code === leagueCode);
    if (!mapping) continue;
    let season = await db.collection<any>("sportsApiSeasons").findOne({ tournamentId: mapping.sportsApiUniqueTournamentId });
    const cachedSeasonStart = Number(String(season?.year ?? "").split("/")[0]);
    if (season?.id && cachedSeasonStart !== seasonYear && cachedSeasonStart !== seasonYear % 100) {
      season = null;
    }
    // A fresh deployment may not have the season cache yet. Resolve it once
    // from the provider rather than silently skipping the competition.
    if (!season?.id) {
      const seasonsResponse = await getSportsApiTournamentSeasons(mapping.sportsApiUniqueTournamentId);
      const seasonsPayload = seasonsResponse as any;
      const seasons = seasonsPayload?.seasons ?? seasonsPayload?.data ?? [];
      const matching = Array.isArray(seasons)
        ? seasons.find((candidate: any) => {
            const start = Number(String(candidate?.year ?? "").split("/")[0]);
            return start === seasonYear || start === seasonYear % 100;
          }) ?? seasons[0]
        : null;
      if (matching?.id) {
        season = {
          tournamentId: mapping.sportsApiUniqueTournamentId,
          id: matching.id,
          name: matching.name,
          year: matching.year,
          cachedAt: now.getTime(),
        };
        await db.collection("sportsApiSeasons").updateOne(
          { tournamentId: mapping.sportsApiUniqueTournamentId },
          { $set: season },
          { upsert: true },
        );
      }
    }
    const seasonStart = Number(String(season?.year ?? "").split("/")[0]);
    if (!season?.id || (seasonStart !== seasonYear && seasonStart !== seasonYear % 100)) continue;
    const dailyKey = today + ":" + leagueCode;
    // A successful table is final for this provider day. Failed/unverified
    // attempts may retry after a cooldown so a transient provider response
    // cannot permanently suppress standings for the rest of the day.
    const previous = await runs.findOne({ _id: dailyKey }, { projection: { status: 1, finishedAt: 1 } });
    const materialized = await db.collection<any>("leagueStandings").findOne(
      { _id: "sportsapi:" + leagueCode + ":" + seasonYear, verified: true },
      { projection: { updatedAt: 1, rows: 1 } },
    );
    const hasMaterializedForm = Array.isArray(materialized?.rows) && materialized.rows.every((row: any) => Array.isArray(row?.form));
    if (previous?.status === "OK" && hasMaterializedForm && materialized?.updatedAt && now.getTime() - new Date(materialized.updatedAt).getTime() < 48 * 60 * 60_000) continue;
    // Retry an unverified table on the next operational cycle after a short
    // cooldown; a six-hour lockout hid FR1/IT1 after a transient key/provider
    // failure and delayed newly added cup competitions.
    if (previous?.status !== "OK" && previous?.finishedAt && now.getTime() - new Date(previous.finishedAt).getTime() < 30 * 60_000) continue;
    const reservation = await runs.updateOne(
      // An older worker could record OK before materializing the table. Treat
      // that state as retryable when `materialized` is absent or stale; this
      // prevents a competition from being permanently skipped for the day.
      { _id: dailyKey, $or: [{ status: { $exists: false } }, { status: { $in: ["OK", "UNVERIFIED", "FAILED", "RESERVED"] } }] },
      { $set: { createdAt: previous?.createdAt ?? now, leagueCode, day: today, status: "RESERVED", startedAt: now } },
      { upsert: !previous },
    );
    if (!reservation.upsertedCount && !reservation.modifiedCount) continue;
    requests++;
    const response = await fetchSportsApi<any>(
      "/api/tournament/" + mapping.sportsApiUniqueTournamentId + "/season/" + season.id + "/standings",
    );
    const rows = parseProviderStandings(response);
    if (!rows) {
      await runs.updateOne({ _id: dailyKey }, { $set: { status: "UNVERIFIED", finishedAt: new Date() } });
      continue;
    }
    // The standings endpoint does not consistently include recent form. Build
    // it from LowBlock's already-imported finished fixtures in this same
    // competition/season; never request another provider endpoint for it.
    const teamIds = rows.map((row) => row.team.id);
    const recentFixtures = await db.collection<any>("matches").find({
      provider: "sportsapi", leagueCode,
      status: { $in: ["FINISHED", "FT", "AET"] }, duplicateOf: { $exists: false },
      homeGoals: { $ne: null }, awayGoals: { $ne: null },
      $or: [{ "homeTeam.id": { $in: teamIds } }, { "awayTeam.id": { $in: teamIds } }],
    }, { projection: { homeTeam: 1, awayTeam: 1, homeGoals: 1, awayGoals: 1, kickoffAt: 1 } }).sort({ kickoffAt: -1 }).limit(1000).toArray();
    const formByTeam = new Map<number, Array<"W" | "D" | "L">>();
    for (const fixture of recentFixtures) {
      const homeId = Number(fixture.homeTeam?.id), awayId = Number(fixture.awayTeam?.id);
      const homeGoals = Number(fixture.homeGoals), awayGoals = Number(fixture.awayGoals);
      if (!Number.isInteger(homeId) || !Number.isInteger(awayId) || !Number.isFinite(homeGoals) || !Number.isFinite(awayGoals)) continue;
      const homeResult = homeGoals > awayGoals ? "W" : homeGoals < awayGoals ? "L" : "D";
      const awayResult = homeResult === "W" ? "L" : homeResult === "L" ? "W" : "D";
      for (const [id, result] of [[homeId, homeResult], [awayId, awayResult]] as const) {
        const values = formByTeam.get(id) ?? [];
        if (values.length < 5) values.push(result);
        formByTeam.set(id, values);
      }
    }
    const rowsWithForm = rows.map((row) => ({ ...row, form: formByTeam.get(row.team.id) ?? [] }));
    await db.collection<any>("leagueStandings").updateOne(
      { _id: "sportsapi:" + leagueCode + ":" + seasonYear },
      { $set: {
        rows: rowsWithForm,
        verified: true,
        provider: "sportsapi",
        leagueCode,
        seasonStartYear: seasonYear,
        competitionKind: getLeague(leagueCode)?.kind ?? "TOURNAMENT",
        standingType: getLeague(leagueCode)?.kind === "LEAGUE" ? "league" : leagueCode === "UCL" ? "mixed" : "cup_or_groups",
        source: "sportsapi-official",
        updatedAt: new Date(),
      } },
      { upsert: true },
    );
    await runs.updateOne({ _id: dailyKey }, { $set: { status: "OK", rows: rowsWithForm.length, finishedAt: new Date() } });
    updated++;
    updatedLeagues.push(leagueCode);
  }
  return { enabled: true, requests, updated, updatedLeagues };
}
