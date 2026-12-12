import { NextResponse } from "next/server";

export const dynamic = "force-static";

export function GET() {
  return NextResponse.json({
    protocol_version: "0.1",
    organization: { name: "LowBlock", domain: "lowblock.ir" },
    // Website-only discovery is intentional: LowBlock does not yet support
    // Poppy sessions, OAuth account access, or a Company Agent protocol.
    web: {},
  }, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } });
}
