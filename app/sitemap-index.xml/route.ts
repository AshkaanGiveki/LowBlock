import { SITE_URL, historicalResultSitemapNames, sitemapXml } from "@/lib/seo/sitemaps";

export const revalidate = 3600;

export async function GET() {
  const historical = await historicalResultSitemapNames();
  const children = ["core.xml.gz", "locales-fa.xml.gz", "locales-en.xml.gz", "leagues.xml.gz", "teams-0001.xml.gz", "matches-active-0001.xml.gz", ...historical, "editorial-0001.xml.gz"].filter((name, index, all) => all.indexOf(name) === index);
  const xml = sitemapXml(children.map((name) => ({ url: `${SITE_URL}/sitemaps/${name}` })), true);
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
