import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { getDb } from "@/lib/db/mongo";
import { syncVerifiedSportsApiStandings } from "@/lib/football/intelligence/standings";
import { refreshLocalMatchIntelligence } from "@/lib/football/intelligence/history";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Protected operational endpoint for an immediate official standings refresh. */
export async function POST(request: Request) {
  if (!env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const db = await getDb();
    const result = await syncVerifiedSportsApiStandings(db);
    // Materialize the verified tables onto the current match intelligence
    // documents in the same operational pass, so readers do not wait for the
    // next hourly worker cycle.
    const refreshed = await refreshLocalMatchIntelligence(db);
    return NextResponse.json({ ok: true, ...result, refreshed: refreshed.updated });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "standings sync failed" }, { status: 500 });
  }
}
