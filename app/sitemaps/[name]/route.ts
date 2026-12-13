import { entriesForSitemap, sitemapXml } from "@/lib/seo/sitemaps";
import { gzipSitemapResponse } from "@/lib/seo/gzipSitemap";

export const revalidate = 3600;

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const historical = /^matches-results-\\d{4}-\\d{2}(?:-0001)?(?:\\.xml\\.gz)?$/.test(name);
  if (!["static", "leagues", "teams", "matches"].includes(name) && !historical) return new Response("Not found", { status: 404 });
  const xml = sitemapXml(await entriesForSitemap(name));
  return historical ? gzipSitemapResponse(xml) : new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
