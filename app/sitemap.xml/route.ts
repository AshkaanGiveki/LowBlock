import { SITE_URL, sitemapXml } from "@/lib/seo/sitemaps";

export const revalidate = 3600;

export function GET() {
  const children = ["core.xml.gz", "leagues.xml.gz", "teams-0001.xml.gz", "matches-active-0001.xml.gz"];
  const xml = sitemapXml(children.map((name) => ({ url: `${SITE_URL}/sitemaps/${name}` })), true);
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
