import { NextResponse } from "next/server";
import { agentSkillDocuments } from "@/lib/agentDiscovery";
export function GET(_: Request, { params }: { params: Promise<{ skill: string }> }) { return params.then(({ skill }) => { const body = agentSkillDocuments[skill]; return body ? new NextResponse(body, { headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=3600" } }) : new NextResponse("Not found", { status: 404 }); }); }
