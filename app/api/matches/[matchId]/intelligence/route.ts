import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth/session";
import { matchIntelligenceRolloutEnabled } from "@/lib/football/intelligence/rollout";
import { readMatchIntelligence } from "@/lib/football/intelligence/read";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ matchId: string }> }) {
  const percent = Number(process.env.MATCH_INTELLIGENCE_ROLLOUT_PERCENT ?? 0);
  const preview = process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW === "true";
  const viewer = !preview && percent > 0 && percent < 100 ? await currentUserId() : null;
  const enabled = matchIntelligenceRolloutEnabled(viewer, percent, preview);
  if (!enabled) return NextResponse.json({ error: "Match intelligence unavailable" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return readMatchIntelligence(request, context);
}
