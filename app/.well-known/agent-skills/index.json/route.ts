import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { agentSkillDocuments, agentSkills } from "@/lib/agentDiscovery";
export const dynamic = "force-static";
export function GET() { const skills = agentSkills.map((skill) => { const filename = new URL(skill.url).pathname.split("/").at(-1)!; return { ...skill, digest: `sha256:${createHash("sha256").update(agentSkillDocuments[filename]).digest("hex")}` }; }); return NextResponse.json({ $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json", skills }, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } }); }
