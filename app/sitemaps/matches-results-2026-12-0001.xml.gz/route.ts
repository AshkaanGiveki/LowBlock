import { entriesForSitemap, sitemapXml } from "@/lib/seo/sitemaps";
import { gzipSitemapResponse } from "@/lib/seo/gzipSitemap";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export async function GET() { return new Response(gzipSitemapResponse(sitemapXml(await entriesForSitemap("matches-results-2026-12"))).body, { headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Encoding": "gzip", "Cache-Control": "public, max-age=300, stale-while-revalidate=600", Vary: "Accept-Encoding" } }); }
