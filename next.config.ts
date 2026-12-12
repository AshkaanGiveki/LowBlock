import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "img.a.transfermarkt.technology" },
      { protocol: "https", hostname: "tmssl.akamaized.net" },
      { protocol: "https", hostname: "media.api-sports.io" },
      { protocol: "https", hostname: "img.sofascore.com" },
      { protocol: "https", hostname: "digitalhub.fifa.com" },
    ],
  },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/", headers: [
      { key: "Link", value: '</.well-known/api-catalog>; rel="api-catalog", </.well-known/openapi.json>; rel="service-desc", </help>; rel="service-doc", </.well-known/ai-catalog.json>; rel="describedby"' },
      { key: "Vary", value: "Accept" },
    ] }];
  },
  // Award artwork is intentionally not public. Include it in server bundles
  // so the authorized trophy/share routes can stream it in production.
  outputFileTracingIncludes: {
    "/*": ["./lib/server-assets/awards/**/*"],
  },
};
export default nextConfig;
