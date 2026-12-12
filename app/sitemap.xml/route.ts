import { SITE_URL, sitemapXml } from "@/lib/seo/sitemaps";

export const revalidate = 3600;

export function GET() {
  const names = ["static", "leagues", "teams", "matches"];
  const xml = sitemapXml(names.map((name) => ({ url: `${SITE_URL}/sitemaps/${name}` })), true);
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
