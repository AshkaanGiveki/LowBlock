import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/agentDiscovery";

export const dynamic = "force-static";
export function GET() {
  return NextResponse.json({ linkset: [{
    anchor: siteUrl("/api"),
    "service-desc": [{ href: siteUrl("/.well-known/openapi.json"), type: "application/vnd.oai.openapi+json;version=3.1" }],
    "service-doc": [{ href: siteUrl("/help"), type: "text/html" }],
    status: [{ href: siteUrl("/api/health"), type: "application/health+json" }],
  }] }, { headers: { "Content-Type": "application/linkset+json", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } });
}
