import { gzipSync } from "node:zlib";

export function gzipSitemapResponse(xml: string) {
  return new Response(gzipSync(Buffer.from(xml, "utf8")), { headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Encoding": "gzip", "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400", Vary: "Accept-Encoding" } });
}
