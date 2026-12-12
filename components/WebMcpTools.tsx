"use client";
import { useEffect } from "react";

type ToolContext = { registerTool: (tool: any, options?: { signal?: AbortSignal }) => Promise<unknown> };
const schemas = {
  get_today_matches: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } } },
  get_match_intelligence: { type: "object", required: ["matchId"], properties: { matchId: { type: "string", description: "providerMatchId from the fixture feed" }, provider: { type: "string", enum: ["sportsapi", "football-api"] } } },
  get_leaderboard: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 50 }, weekly: { type: "boolean" }, leagueCode: { type: "string" } } },
  open_lowblock_page: { type: "object", required: ["path"], properties: { path: { type: "string", enum: ["/matches", "/lowblock", "/leagues", "/help"] } } },
};
export function WebMcpTools() { useEffect(() => { const context = (document as any).modelContext || (navigator as any).modelContext as ToolContext | undefined; if (!context?.registerTool) return; const controller = new AbortController(); const getJson = async (path: string) => { const response = await fetch(path, { headers: { Accept: "application/json" }, signal: controller.signal }); return response.ok ? response.json() : { error: `Request failed (${response.status})` }; }; const tools = [
    { name: "get_today_matches", description: "List LowBlock's currently published football fixtures available for prediction.", inputSchema: schemas.get_today_matches, execute: (input: any) => getJson(`/api/matches?limit=${Math.min(Math.max(Number(input?.limit || 20), 1), 50)}`) },
    { name: "get_match_intelligence", description: "Read persisted score, incidents, lineups, form, head-to-head and verified standings for a LowBlock match.", inputSchema: schemas.get_match_intelligence, execute: (input: any) => getJson(`/api/matches/${encodeURIComponent(input.matchId)}/intelligence${input.provider ? `?provider=${encodeURIComponent(input.provider)}` : ""}`) },
    { name: "get_leaderboard", description: "Read LowBlock's public rankings, optionally scoped to a weekly period or competition.", inputSchema: schemas.get_leaderboard, execute: (input: any) => getJson(`/api/leaderboards?limit=${Math.min(Math.max(Number(input?.limit || 20), 1), 50)}${input?.weekly ? "&weekly=true" : ""}${input?.leagueCode ? `&leagueCode=${encodeURIComponent(input.leagueCode)}` : ""}`) },
    { name: "open_lowblock_page", description: "Navigate the browser to a supported LowBlock page.", inputSchema: schemas.open_lowblock_page, execute: (input: any) => { const allowed = new Set(["/matches", "/lowblock", "/leagues", "/help"]); const path = allowed.has(input?.path) ? input.path : "/matches"; window.location.assign(path); return { opened: path }; } },
  ]; Promise.all(tools.map((tool) => context.registerTool(tool, { signal: controller.signal }))).catch(() => undefined); return () => controller.abort(); }, []); return null; }
