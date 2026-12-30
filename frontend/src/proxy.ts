import { NextResponse, type NextRequest } from "next/server";

/**
 * The browser only ever talks to this origin, so the session cookie stays first-party and there is no CORS to get wrong.
 * API_URL is read while the server runs: one image fits every environment.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  return NextResponse.rewrite(new URL(pathname + search, process.env.API_URL || "http://localhost:8080"));
}
/** Everything but what is too large or too slow for a proxy, see `lib/pass.ts`. */
export const config = { matcher: "/api/((?!v1/assessment/cases/[^/]+/(?:upload|export)(?:/|$)).*)" };
