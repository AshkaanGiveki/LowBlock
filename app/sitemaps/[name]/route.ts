import { entriesForSitemap, sitemapXml } from "@/lib/seo/sitemaps";

export const revalidate = 3600;

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!["static", "leagues", "teams", "matches"].includes(name)) return new Response("Not found", { status: 404 });
  const xml = sitemapXml(await entriesForSitemap(name));
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
