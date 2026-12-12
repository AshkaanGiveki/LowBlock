import { entriesForSitemap, sitemapXml } from "@/lib/seo/sitemaps";
import { gzipSitemapResponse } from "@/lib/seo/gzipSitemap";
export const revalidate = 3600;
export async function GET() { return gzipSitemapResponse(sitemapXml(await entriesForSitemap("matches-results-2026-12"))); }
