import fs from "node:fs";
import { createHash } from "node:crypto";
import { getDb, closeMongo, withMongoTransaction } from "../lib/db/mongo";
import { appDateKey } from "../lib/football/scheduleWindow";
import { reserveSportsApiQuotaBatch, getSportsApiQuota } from "../lib/football/sportsapi/rest";
import { env } from "../lib/env";
import { SportsApiFootballProvider } from "../lib/football/sportsapi/provider";
import { normalizeSportsApiMatch } from "../lib/football/sportsapi/normalizer";
import { restResultFingerprint } from "../lib/football/sportsapi/authority";

const root = process.argv[3] || "/tmp/lowblock-fixture-sync";
async function plan() {
  const db = await getDb();
  const now = new Date();
  const requestedDates = (process.env.REQUESTED_DATES ?? "").split(",").map(x => x.trim()).filter(Boolean);
  if (requestedDates.some(x => !/^\d{4}-\d{2}-\d{2}$/.test(x)) || requestedDates.length > 7) throw new Error("Expected at most seven ISO dates");
  const dates = requestedDates.length ? requestedDates : [appDateKey(now), appDateKey(new Date(now.getTime() + 86400000))];
  const gaps = await db.collection<any>("sportsApiDailyFixtures").find({ "data.complete": false,
    dateString: { $gte: appDateKey(new Date(now.getTime() - 7 * 86400000)), $lt: dates[0] },
  }).sort({ dateString: -1 }).toArray();
  const tasks: any[] = [];
  for (const date of [...dates, ...gaps.map(x => x.dateString)]) {
    const prior = await db.collection<any>("sportsApiDailyFixtures").findOne({ dateString: date });
    const recent = prior && now.getTime() - new Date(prior.updatedAt).getTime() < 24 * 3600000;
    if (!requestedDates.length && recent && prior.data?.complete === false && prior.nextPage > 1) tasks.push({ date, page: prior.nextPage, totalPages: prior.totalPages, resume: true });
    else if (requestedDates.length || !recent || prior.data?.complete !== true) tasks.push({ date, page: 1 });
    else if (date === dates[0] && now.getTime() - new Date(prior.headUpdatedAt ?? prior.updatedAt).getTime() > 3 * 3600000)
      tasks.push({ date, page: 1, headOnly: true });
  }
  const quota = await getSportsApiQuota();
  // Keep four request slots for the daily result reconciliation path. Unused hosted
  // reservations are refunded transactionally after the artifact is imported.
  const allowance = tasks.length ? Math.max(0, Math.min(8, (quota.remaining ?? 0) - 4)) : 0;
  const id = `${process.env.GITHUB_RUN_ID || now.getTime()}:${process.env.GITHUB_RUN_ATTEMPT || 1}`;
  const day = now.toISOString().slice(0, 10);
  const fingerprint = createHash("sha256").update(env.SPORTSAPI_API_KEY || "missing").digest("hex").slice(0, 16);
  const reservation = allowance ? await reserveSportsApiQuotaBatch(allowance, "hosted-fixture-discovery") : null;
  const budget = reservation?.allowed ? allowance : 0;
  const data = { id, day, quotaId: `${day}:${fingerprint}`, budget, tasks: budget ? tasks : [], plannedAt: now.toISOString() };
  await db.collection<any>("hostedFixtureReservations").updateOne({ _id: id }, { $setOnInsert: { ...data, status: "RESERVED" } }, { upsert: true });
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(`${root}/plan.json`, JSON.stringify(data));
  console.log(JSON.stringify({ planned: tasks.length, budget, quotaRemaining: quota.remaining }));
}
async function persist() {
  const db = await getDb();
  const plan = JSON.parse(fs.readFileSync(`${root}/plan.json`, "utf8"));
  const report = JSON.parse(fs.readFileSync(`${root}/report.json`, "utf8"));
  if (!Number.isInteger(report.attempts) || report.attempts < 0 || report.attempts > plan.budget) throw new Error("Invalid attempt accounting");
  const provider = new SportsApiFootballProvider();
  let imported = 0;
  for (const item of report.pages) {
    const prior = await db.collection<any>("sportsApiDailyFixtures").findOne({ dateString: item.date });
    const body = item.body;
    const events = new Map<string, any>((prior?.data?.events ?? []).map((e: any) => [String(e.id ?? e.eventId), e]));
    for (const e of body.events) events.set(String(e.id ?? e.eventId), e);
    // Partial pages still add useful fixtures, but can never claim coverage.
    // Match documents retain the complete provider payload. The daily coverage
    // record is only a resumable index; keep it compact so it can never exceed
    // MongoDB's 16 MB BSON document limit on large schedule days.
    const matches = body.events.map(normalizeSportsApiMatch).filter((x: any) => x !== null);
    imported += await provider.saveMatches(db, matches, new Date(item.fetchedAt));
    const page = item.page, totalPages = Number(body.totalPages ?? 1);
    const sequential = page === (prior?.nextPage ?? 1) || page === 1;
    const nextPage = item.headOnly ? prior?.nextPage ?? totalPages + 1 : sequential ? page + 1 : prior?.nextPage ?? 1;
    const complete = item.headOnly ? prior?.data?.complete === true : nextPage > totalPages;
    const mergedEvents = [...events.values()];
    const fullBytes = Buffer.byteLength(JSON.stringify(mergedEvents), "utf8");
    const compactEvents = fullBytes <= 12_000_000
      ? mergedEvents
      : mergedEvents.map((e: any) => ({ id: e.id ?? e.eventId, eventId: e.eventId ?? e.id }));
    await db.collection("sportsApiDailyFixtures").updateOne({ dateString: item.date }, { $set: {
      dateString: item.date, nextPage, totalPages,
      data: {
        success: true,
        complete,
        events: compactEvents,
        eventCount: mergedEvents.length,
        eventsCompacted: fullBytes > 12_000_000,
        fetchedAt: item.fetchedAt,
      },
      updatedAt: new Date(item.fetchedAt), ...(page === 1 ? { headUpdatedAt: new Date(item.fetchedAt) } : {}),
      expiresAt: new Date(Date.now() + 5 * 60000), source: "hosted-rest",
    } }, { upsert: true });
  }
  for (const error of report.errors) {
    if (error.message === "Incomplete or inconsistent schedule page") await db.collection("sportsApiDailyFixtures").updateOne(
      { dateString: error.date }, { $set: { nextPage: 1, "data.complete": false } },
    );
  }
  await withMongoTransaction(async (tx, session) => {
    const reservation = await tx.collection<any>("hostedFixtureReservations").findOne({ _id: plan.id }, { session });
    if (!reservation || reservation.status !== "RESERVED") return;
    await tx.collection<any>("sportsApiQuotaReservations").updateOne({ _id: plan.quotaId },
      { $inc: { used: -(plan.budget - report.attempts) } }, { session });
    await tx.collection<any>("hostedFixtureReservations").updateOne({ _id: plan.id, status: "RESERVED" },
      { $set: { status: "IMPORTED", attempts: report.attempts, finishedAt: new Date() } }, { session });
  });
  const dates = [...new Set(plan.tasks.map((x: any) => x.date))];
  const coverage = await db.collection<any>("sportsApiDailyFixtures").find({ dateString: { $in: dates } },
    { projection: { dateString: 1, nextPage: 1, totalPages: 1, "data.complete": 1 } }).toArray();
  await db.collection("syncRuns").insertOne({ provider: "sportsapi", mode: "hosted-rest-discovery", startedAt: new Date(plan.plannedAt),
    finishedAt: new Date(), status: report.errors.length || report.pending?.length || coverage.some(x => !x.data?.complete) ? "PARTIAL" : "OK", listRequests: report.attempts, fixturesUpdated: imported, coverage, errors: report.errors });
  console.log(JSON.stringify({ imported, attempts: report.attempts, coverage, errors: report.errors }));
  if (report.errors.length || report.pending?.length || coverage.some(x => !x.data?.complete)) process.exitCode = 1;
}
async function migrate() {
  const db = await getDb();
  // Trust only the retained original REST body, never the old canonical score
  // that a socket may have changed. This also repairs legacy settlement input.
  const records = await db.collection<any>("matches").find({ provider: "sportsapi", resultSource: { $ne: "rest" },
    $or: [{ "rawApiResponse.status.type": "finished" }, { "rawApiResponse.status.code": 100 }],
  }).toArray();
  const provider = new SportsApiFootballProvider();
  let verified = 0;
  for (let offset = 0; offset < records.length; offset += 100) {
    const batch = records.slice(offset, offset + 100).flatMap(record => {
      const match = normalizeSportsApiMatch(record.rawApiResponse);
      if (!match || !restResultFingerprint(match)) return [];
      return [{ ...match, restFetchedAt: new Date(record.updatedAt) }];
    });
    verified += await provider.saveMatches(db, batch);
  }
  console.log(JSON.stringify({ legacyRestFinalsVerified: verified }));
}
const action = process.argv[2];
(action === "plan" ? plan() : action === "import" ? persist() : action === "migrate" ? migrate() : Promise.reject(new Error("Expected plan, import or migrate")))
  .catch(error => { console.error(error.message); process.exitCode = 1; }).finally(closeMongo);
