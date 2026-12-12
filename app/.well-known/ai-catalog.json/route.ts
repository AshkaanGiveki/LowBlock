import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/agentDiscovery";
export const dynamic = "force-static";
export function GET() { return NextResponse.json({ specVersion: "1.0", host: { displayName: "LowBlock", identifier: "did:web:lowblock.ir" }, entries: [
  { identifier: "urn:air:lowblock.ir:api:football", displayName: "LowBlock Public Football API", type: "application/vnd.oai.openapi+json", url: siteUrl("/.well-known/openapi.json"), representativeQueries: ["what football matches are available to predict", "show current LowBlock fixtures", "read the LowBlock public API"] },
  { identifier: "urn:air:lowblock.ir:server:football-intelligence", displayName: "LowBlock Football Intelligence MCP", type: "application/mcp-server-card+json", url: siteUrl("/.well-known/mcp/server-card.json"), representativeQueries: ["get persisted football match intelligence", "show live incidents and lineups for a match", "find LowBlock leaderboard rankings"] },
  { identifier: "urn:air:lowblock.ir:agent:football", displayName: "LowBlock Football Agent", type: "application/agent-card+json", url: siteUrl("/.well-known/agent-card.json"), representativeQueries: ["discover LowBlock football agent capabilities", "ask LowBlock about fixtures", "connect to LowBlock match intelligence"] },
] }, { headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } }); }
