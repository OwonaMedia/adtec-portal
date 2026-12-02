import { NextResponse, type NextRequest } from "next/server";

// Geschuetzt ist nur das Kunden-Dashboard. Die LP-Webseite (Startseite, statische Seiten, Blog, Assets) ist oeffentlich.
// Die Middleware prueft nur, ob das Session-Cookie vorhanden ist;
// die Gueltigkeit (DB) prueft jede Seite/Route/Aktion selbst (currentUser / requireUser).
const PUBLIC = [/^\/login\/?$/, /^\/invite\/[^/]+\/?$/, /^\/reset\/[^/]+\/?$/];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  if (req.cookies.get("lw_session")?.value) return NextResponse.next();
  if (req.method !== "GET" && req.method !== "HEAD") return new NextResponse("Unauthorized", { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = { matcher: ["/(dashboard|tasks|permits|budget|risks|diary|documents|messages|team|codes|my|chat|files|account)(/.*)?", "/login", "/invite/:path*", "/reset/:path*"] };
