import { NextRequest, NextResponse } from "next/server";
export function middleware(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set("x-lowblock-locale", request.nextUrl.pathname.startsWith("/en") ? "en" : "fa");
  const accept = request.headers.get("accept") || "";
  if (request.nextUrl.pathname === "/" && /(^|[ ,])text\/markdown(?:[ ,;]|$)/i.test(accept)) {
    return NextResponse.rewrite(new URL("/agent-markdown", request.url), { request: { headers } });
  }
  return NextResponse.next({ request: { headers } });
}
export const config = { matcher: ["/", "/en/:path*", "/fa/:path*"] };
