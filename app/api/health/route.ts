import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
export function GET() { return NextResponse.json({ status: "ok", service: "lowblock", version: "1.0.0", time: new Date().toISOString() }, { headers: { "Cache-Control": "no-store", "Content-Type": "application/health+json" } }); }
