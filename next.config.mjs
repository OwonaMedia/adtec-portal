/** @type {import('next').NextConfig} */
const secure = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Cache-Control", value: "private, no-store" },
  {
    key: "Content-Security-Policy",
    // Next.js braucht Inline-Skripte fuer Hydration; kein Fremd-Code, keine Einbettung.
    value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

// LP-Webseite: oeffentlich, indexierbar, Bilder von Unsplash erlaubt.
const publicSite = [
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://images.unsplash.com; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" },
];
const SEGMENTS = "dashboard|tasks|permits|budget|risks|diary|documents|messages|team|codes|my|chat|files|login|invite|reset|c|api";
const APP = `(${SEGMENTS})`;

export default {
  poweredByHeader: false,
  // Datei-Uploads über Server Actions (Vercel erlaubt max. 4,5 MB pro Anfrage).
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  async rewrites() {
    return [
      { source: "/", destination: "/index.html" },
      { source: "/adtec-logo.jpeg", destination: "https://www.ndasi.com/ADTEC.jpeg" },
    ];
  },
  async headers() {
    // Kunden-Dashboard: privat, nie indexieren, nie cachen, kein Referrer (Einladungslinks!).
    return [
      { source: `/${APP}/:path*`, headers: secure },
      { source: `/${APP}`, headers: secure },
      { source: `/:path((?!(?:${SEGMENTS})(?:/|$)).*)`, headers: publicSite },
    ];
  },
};
