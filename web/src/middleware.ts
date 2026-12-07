import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/impressum", "/datenschutz", "/terminal", "/manifest.webmanifest", "/icon.svg", "/robots.txt"];

/** Sends visitors without a session hint to the sign-in page. The API still checks every request. */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (req.cookies.get("zw_auth")?.value) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/|_next/|favicon|fonts/).*)"],
};
