import { NextResponse } from "next/server";
import { publicAgentTools, siteUrl } from "@/lib/agentDiscovery";
export const dynamic = "force-static";
export function GET() { return NextResponse.json({ serverInfo: { name: "LowBlock Football Intelligence", version: "1.0.0" }, transport: { type: "streamable-http", endpoint: siteUrl("/mcp") }, endpoint: siteUrl("/mcp"), capabilities: { tools: Object.fromEntries(publicAgentTools.map((tool) => [tool.name, { description: tool.description }])) } }, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } }); }
