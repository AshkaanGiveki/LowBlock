import { env } from "@/lib/env";

const configuredSiteUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
export const SITE_URL = process.env.NODE_ENV === "production" && /localhost|127\\.0\\.0\\.1/.test(configuredSiteUrl)
  ? "https://lowblock.ir"
  : configuredSiteUrl;
export const siteUrl = (path: string) => `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;

export const agentSkillDocuments: Record<string, string> = {
  "football-fixtures.md": "# LowBlock football fixtures\n\nUse `GET /api/matches?limit=30` for the public fixture feed. Each item includes providerMatchId, teams, competition, kickoff and status.\n",
  "match-intelligence.md": "# LowBlock match intelligence\n\nUse `GET /api/matches/{providerMatchId}/intelligence` to read persisted match intelligence. The response exposes availability flags so consumers can distinguish verified data from unavailable data.\n",
  "leaderboards.md": "# LowBlock leaderboards\n\nUse `GET /api/leaderboards?limit=20`. Add `weekly=true`, `leagueCode`, or `seasonStartYear` to scope the public ranking.\n",
};

export const publicAgentTools = [
  { name: "get_today_matches", description: "List the currently published LowBlock football fixtures available for prediction." },
  { name: "get_match_intelligence", description: "Read persisted score, incidents, lineups, form, head-to-head and standings for a match." },
  { name: "get_leaderboard", description: "Read the public LowBlock leaderboard, optionally for a competition or weekly period." },
  { name: "open_lowblock_page", description: "Navigate the browser to a supported LowBlock page." },
] as const;

export const agentSkills = [
  { name: "football-fixtures", type: "skill-md", description: "Discover current football fixtures and prediction availability from LowBlock.", url: siteUrl("/.well-known/agent-skills/football-fixtures.md") },
  { name: "match-intelligence", type: "skill-md", description: "Retrieve persisted match intelligence including live details, form, head-to-head and verified standings.", url: siteUrl("/.well-known/agent-skills/match-intelligence.md") },
  { name: "leaderboards", type: "skill-md", description: "Read public LowBlock leaderboard rankings and competition scopes.", url: siteUrl("/.well-known/agent-skills/leaderboards.md") },
] as const;
