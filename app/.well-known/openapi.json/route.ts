import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/agentDiscovery";

export const dynamic = "force-static";
export function GET() {
  return NextResponse.json({ openapi: "3.1.0", info: { title: "LowBlock Public API", version: "1.0.0", description: "Read-only football fixtures, match intelligence and public leaderboards." }, servers: [{ url: siteUrl("/") }], paths: {
    "/api/matches": { get: { operationId: "listMatches", summary: "List published football fixtures", parameters: [{ name: "limit", in: "query", schema: { type: "integer", maximum: 50 } }], responses: { "200": { description: "Fixture page" } } } },
    "/api/matches/{matchId}/intelligence": { get: { operationId: "getMatchIntelligence", summary: "Read persisted match intelligence", parameters: [{ name: "matchId", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Match intelligence" }, "404": { description: "Match not found" } } } },
    "/api/leaderboards": { get: { operationId: "getLeaderboard", summary: "Read public rankings", responses: { "200": { description: "Leaderboard page" } } } },
  } }, { headers: { "Content-Type": "application/vnd.oai.openapi+json;version=3.1", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } });
}
