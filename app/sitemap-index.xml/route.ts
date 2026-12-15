import { sitemapIndexResponse } from "@/lib/seo/sitemaps";

export const revalidate = 300;

export async function GET() {
  return sitemapIndexResponse();
}
