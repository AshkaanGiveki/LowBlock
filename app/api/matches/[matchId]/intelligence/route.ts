import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth/session";
import { matchIntelligenceRolloutEnabled } from "@/lib/football/intelligence/rollout";
import { readMatchIntelligence } from "@/lib/football/intelligence/read";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ matchId: string }> }) {
  const enabled = matchIntelligenceRolloutEnabled(
    await currentUserId(),
    Number(process.env.MATCH_INTELLIGENCE_ROLLOUT_PERCENT ?? 0),
    process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW === "true",
  );
  if (!enabled) return NextResponse.json({ error: "Match intelligence unavailable" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return readMatchIntelligence(request, context);
}
