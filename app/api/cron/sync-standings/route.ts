import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { getDb } from "@/lib/db/mongo";
import { syncVerifiedSportsApiStandings } from "@/lib/football/intelligence/standings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Protected operational endpoint for an immediate official standings refresh. */
export async function POST(request: Request) {
  if (!env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const result = await syncVerifiedSportsApiStandings(await getDb());
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "standings sync failed" }, { status: 500 });
  }
}
