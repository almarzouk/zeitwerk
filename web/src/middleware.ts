import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/willkommen", "/login", "/impressum", "/datenschutz", "/terminal", "/manifest.webmanifest", "/icon.svg", "/robots.txt"];

/**
 * Without a session hint, "/" shows the public landing page and every other app page
 * sends the visitor to the sign-in page. With a hint, "/" forwards to the role's home.
 * The API still checks every request.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (req.cookies.get("zw_auth")?.value) return NextResponse.next();
  const url = req.nextUrl.clone();
  if (pathname === "/") {
    url.pathname = "/willkommen";
    return NextResponse.rewrite(url);
  }
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/|_next/|favicon|fonts/).*)"],
};
