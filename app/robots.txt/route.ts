import { siteUrl } from "@/lib/agentDiscovery";
export function GET() { return new Response(`User-agent: *\nAllow: /\nContent-Signal: ai-train=no, search=yes, ai-input=no\nAgentmap: ${siteUrl("/.well-known/ai-catalog.json")}\n\nSitemap: ${siteUrl("/sitemap.xml")}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } }); }
