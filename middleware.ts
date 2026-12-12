import { NextRequest, NextResponse } from "next/server";
export function middleware(request: NextRequest) { const accept = request.headers.get("accept") || ""; if (request.nextUrl.pathname === "/" && /(^|[ ,])text\/markdown(?:[ ,;]|$)/i.test(accept)) { return NextResponse.rewrite(new URL("/agent-markdown", request.url), { request: { headers: new Headers(request.headers) } }); } return NextResponse.next(); }
export const config = { matcher: ["/"] };
