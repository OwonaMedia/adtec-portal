import { NextResponse, type NextRequest } from "next/server";

// Geschuetzt ist nur das Kunden-Dashboard. Die LP-Webseite (Startseite, statische Seiten, Blog, Assets) ist oeffentlich.
// Die Middleware prueft nur, ob das Session-Cookie vorhanden ist;
// die Gueltigkeit (DB) prueft jede Seite/Route/Aktion selbst (currentUser / requireUser).
const PUBLIC = [/^\/login\/?$/, /^\/invite\/[^/]+\/?$/, /^\/reset\/[^/]+\/?$/];

// CSP nur fuer den Blog: Next.js braucht Inline-Skripte fuer Hydration und
// den RSC-Strom (self.__next_f.push, $RC). Der statische CSP-Header aus
// next.config.mjs (publicSite, script-src 'self') blockiert sie, die Seite
// bleibt beim Lade-Skeleton stehen (hell = weiss, dunkel = schwarz).
// Darum bekommt /blog eine Nonce-CSP aus der Middleware (Next.js-Doku,
// "Content Security Policy"): eine frische Nonce pro Request; die CSP
// steht auf dem Request (nur dann stempelt Next.js die Nonce in die
// Skripte, die es rendert) UND als script-src-Nonce auf der Response.
// KEIN 'unsafe-inline'.
// Zwei CSP-Header werden vom Browser beide durchgesetzt (Schnittmenge) –
// darum steht in next.config.mjs fuer /blog kein statischer CSP-Header mehr.
function buildBlogCsp(nonce: string): string {
  // style-src bleibt 'unsafe-inline' wie bisher: layout.tsx und AppEnhance
  // rendern Inline-<style> (Accent-Variablen, Fortschrittsbalken); nur
  // script-src war der Fehler. Alle anderen Freigaben = publicSite.
  // 'unsafe-eval' nur in Development: React nutzt dort eval fuer bessere
  // Fehler-Stacks; in Production ist es nicht noetig (Next.js-Doku).
  const evalPart = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${evalPart}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://images.unsplash.com",
    // media-src: Die Reel-MP4s liegen nicht auf der Portal-Domain, sondern
    // auf owonamedia.de (TR_PUBLIC_BASE_URL der tenant-reels). Ohne diese
    // Zeile gilt default-src 'self' und der Browser blockiert das Video –
    // sichtbar bleibt nur das Poster. img-src braucht die Domain nicht:
    // Cover/Poster kommen von 'self' (/media/…), die Reel-.cover.jpg auf
    // owonamedia.de wird nirgends als <img>/poster eingebunden.
    "media-src 'self' https://owonamedia.de",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/blog" || pathname.startsWith("/blog/")) {
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-public-lang", req.nextUrl.searchParams.get("lang") === "fr" ? "fr" : "en");
    // Root-Layout: auf /blog keinen <main>-Rahmen und keinen Impressum-
    // Footer (BlogChrome bringt Kopf/Fuss der Website selbst mit).
    requestHeaders.set("x-blog-page", "1");
    // Prefetch-Anfragen (next/link) bekommen keinen Nonce: Die Antwort ist
    // ein RSC-Payload, kein Dokument; die CSP wuerde dort verworfen.
    if (req.headers.get("next-router-prefetch") === "1") {
      return NextResponse.next({ request: { headers: requestHeaders } });
    }
    const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
    const csp = buildBlogCsp(nonce);
    requestHeaders.set("x-nonce", nonce);
    // Die CSP muss AUCH auf den Request-Headern stehen: Nur dann liest
    // Next.js die Nonce beim Rendern und stempelt sie in alle Skripte
    // (Next.js-Doku, "Content Security Policy"). Stand sie nur auf der
    // Response (Bug bis 01.01.2027), trug kein einziges gerendertes
    // Skript die Nonce (0/53 auf /blog, 0/32 auf Artikelseiten) und
    // 'strict-dynamic' blockierte alle – Blog-Liste und Artikel blieben
    // endlos beim Lade-Skeleton stehen.
    requestHeaders.set("Content-Security-Policy", csp);
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", csp);
    return response;
  }
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  if (req.cookies.get("lw_session")?.value) return NextResponse.next();
  if (req.method !== "GET" && req.method !== "HEAD") return new NextResponse("Unauthorized", { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = { matcher: ["/(dashboard|tasks|permits|budget|risks|diary|documents|messages|team|codes|my|chat|files|account|content|site)(/.*)?", "/login", "/invite/:path*", "/reset/:path*", "/blog", "/blog/:path*"] };
