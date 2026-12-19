import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/mongo";
import { currentUserId } from "@/lib/auth/session";
import { isPredictionLocked } from "@/lib/domain/predictionLock";
const body = z.object({
  matchId: z.string().min(1),
  homeGoals: z.number().int().min(0).max(30),
  awayGoals: z.number().int().min(0).max(30),
});
export async function POST(req: Request) {
  const userId = await currentUserId();
  if (!userId)
    return NextResponse.json({ error: "AUTH_REQUIRED" }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "INVALID_PREDICTION" }, { status: 400 });
  const db = await getDb();
  const match = await db
    .collection<any>("matches")
    .findOne({
      provider: { $in: ["football-api", "sportsapi"] },
      providerMatchId: parsed.data.matchId,
      duplicateOf: { $exists: false },
      rawApiResponse: { $exists: true },
    });
  if (!match)
    return NextResponse.json({ error: "MATCH_NOT_FOUND" }, { status: 404 });
  if (isPredictionLocked(match))
    return NextResponse.json({ error: "PREDICTION_LOCKED" }, { status: 409 });
  const now = new Date();
  const predictionWrite = await db
    .collection("predictions")
    .updateOne(
      { userId, matchId: parsed.data.matchId },
      {
        $set: { ...parsed.data, userId, updatedAt: now },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true },
    );
  if (typeof match.leagueCode === "string" && ObjectId.isValid(userId))
    await db
      .collection("users")
      .updateOne(
        { _id: new ObjectId(userId) },
        {
          $addToSet: { favoriteTournamentIds: match.leagueCode },
          $pull: { favoriteTournamentExclusions: match.leagueCode },
          $set: { updatedAt: now },
        },
      );
  // Only the user’s first-ever stored prediction should count as a first_prediction.
  const isNewPrediction = predictionWrite.upsertedCount === 1;
  const isFirstPrediction = isNewPrediction &&
    (await db.collection("predictions").countDocuments({ userId }, { limit: 2 })) === 1;
  return NextResponse.json({ ok: true, created: isFirstPrediction });
}
