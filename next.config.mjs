import { existsSync } from "node:fs";
import { readTenantId } from "./scripts/tenant-id.mjs";

const tenantId = readTenantId();
if (!existsSync(new URL("./public/index.html", import.meta.url))) {
  throw new Error(`public/index.html fehlt. Zuerst: TENANT_ID=${tenantId} node scripts/prepare-tenant.mjs`);
}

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
    value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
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

// Blog: KEIN statischer CSP-Header. Die Nonce-CSP kommt aus middleware.ts
// (pro Request, script-src 'nonce-…' 'strict-dynamic'). Zwei CSP-Header
// werden vom Browser beide durchgesetzt (Schnittmenge) – ein statischer
// Header hier wuerde den Nonce-Fix wirkungslos machen. Alle anderen
// Header (Referrer, nosniff, Frame, HSTS) gelten fuer /blog wie bisher.
const publicSiteNoCsp = publicSite.filter((h) => h.key !== "Content-Security-Policy");

const SEGMENTS = "dashboard|tasks|permits|budget|risks|diary|documents|messages|team|codes|my|chat|files|login|invite|reset|c|api|content|site";
const APP = `(${SEGMENTS})`;

const tenantTrace = [
  `./tenants/${tenantId}/**/*.json`,
  `./tenants/${tenantId}/public/**/*.html`,
];
const tracedRoutes = [
  "/api/jobs/blog",
  "/api/jobs/social",
  "/api/jobs/deliver",
  "/api/reels/next",
  "/api/reels/[id]/result",
  "/content",
  "/blog",
  "/blog/[slug]",
  "/site",
  "/site-page/[page]",
];

export default {
  poweredByHeader: false,
  // Datei-Uploads über Server Actions (Vercel erlaubt max. 4,5 MB pro Anfrage).
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  // process.cwd()/tenants/<id>/... ist für den Tracer kein fester Pfad. Die JSON-Dateien
  // hängen zusätzlich über generated/ im Bundle. Die HTML-Seiten braucht der Themen-Extractor.
  outputFileTracingIncludes: Object.fromEntries(tracedRoutes.map((route) => [route, tenantTrace])),
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/sitemap.xml", destination: "/site-sitemap" },
        // Seiten mit Änderungen aus /site. Fehlt die Datenbank, kommt das Original.
        { source: "/", destination: "/site-page/index" },
        { source: "/:page(index|services|portfolio|faq|about|contact).html", destination: "/site-page/:page" },
      ],
    };
  },
  async headers() {
    // Kunden-Dashboard: privat, nie indexieren, nie cachen, kein Referrer (Einladungslinks!).
    return [
      { source: `/${APP}/:path*`, headers: secure },
      { source: `/${APP}`, headers: secure },
      { source: "/blog", headers: publicSiteNoCsp },
      { source: "/blog/:path*", headers: publicSiteNoCsp },
      { source: `/:path((?!(?:${SEGMENTS}|blog)(?:/|$)).*)`, headers: publicSite },
    ];
  },
};
