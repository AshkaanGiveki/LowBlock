import { NextResponse } from "next/server";
import { getMatchesPage } from "@/lib/football/data";
import { publicSearchDocuments, searchDocuments, type SearchDocument } from "@/lib/agentSearch";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  const headers = { "Content-Type": "text/markdown; charset=utf-8", "Accept-Query": "q", "Access-Control-Allow-Origin": "*", Vary: "Accept", "Cache-Control": "public, max-age=60" };
  if (!query) return new NextResponse('# Search results for: ""\n\nProvide a search query with `?q=...`.\n', { status: 400, headers });
  const documents: SearchDocument[] = [...publicSearchDocuments];
  try {
    const page = await getMatchesPage(50, null, { upcomingOnly: false });
    for (const match of page.matches) {
      const home = match.homeTeam?.name ?? "Home team";
      const away = match.awayTeam?.name ?? "Away team";
      documents.push({ title: `${home} vs ${away}`, url: `/matches/${encodeURIComponent(match.providerMatchId)}`, description: `${home} vs ${away} in ${match.leagueCode ?? "football"}. Match status: ${match.status ?? "scheduled"}.`, keywords: [home, away, match.leagueCode ?? "", "match", "fixture", "football"] });
    }
  } catch (error) { console.error("[agent-search] Fixture index unavailable", error); }
  const results = searchDocuments(query, documents);
  const sections = results.length ? results.map((result) => `## [${result.title}](${new URL(result.url, request.url).toString()})\n${result.description}\n\nRelevance: ${result.score}`) : ["No relevant public LowBlock content was found."];
  const body = [`# Search results for: "${query.replace(/"/g, '\\"')}"`, "", ...sections, ""].join("\n");
  return new NextResponse(body, { headers });
}
