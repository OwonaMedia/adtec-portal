import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { middleware } from "../middleware.ts";

// Bug 01.01.2027: Die Blog-CSP stand nur auf der Response. Next.js stempelt
// die Nonce aber nur dann in die gerenderten Skripte, wenn die CSP auch auf
// den Request-Headern steht (Next.js-Doku, "Content Security Policy"). Ohne
// nonce-Attribute blockierte 'strict-dynamic' saemtliche Skripte – /blog und
// die Artikelseiten blieben endlos beim Lade-Skeleton stehen (live geprueft:
// 0/53 Skripte mit Nonce auf /blog, 0/32 auf Artikelseiten).

function nonceFromCsp(csp) {
  const m = /'nonce-([^']+)'/.exec(csp ?? "");
  return m?.[1] ?? null;
}

test("Blog: CSP steht auf Request- und Response-Headern, Nonce identisch", () => {
  const res = middleware(new NextRequest("https://example.test/blog"));
  const csp = res.headers.get("content-security-policy");
  assert.ok(csp, "Response muss eine CSP tragen");
  const nonce = nonceFromCsp(csp);
  assert.ok(nonce, "Response-CSP muss eine Nonce enthalten");
  assert.match(csp, /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/, "script-src unveraendert streng (Nonce + strict-dynamic)");
  assert.equal(csp.includes("script-src 'self' 'unsafe-inline'"), false, "kein unsafe-inline in der script-src");
  // Die durchgereichten Request-Header stehen auf der Middleware-Response
  // als x-middleware-request-* (so uebergibt Next sie an den Renderer).
  assert.equal(res.headers.get("x-middleware-request-x-nonce"), nonce, "x-nonce auf dem Request = Response-Nonce");
  assert.equal(
    res.headers.get("x-middleware-request-content-security-policy"),
    csp,
    "CSP auf dem Request = Response-CSP (nur dann stempelt Next die Nonce in die Skripte)",
  );
  assert.equal(res.headers.get("x-middleware-request-x-public-lang"), "en", "Standard-Sprache en bleibt gesetzt");
});

test("Blog-Artikel: gleiche Nonce-Kette, Sprache aus ?lang=", () => {
  const res = middleware(new NextRequest("https://example.test/blog/ein-artikel?lang=fr"));
  const csp = res.headers.get("content-security-policy");
  const nonce = nonceFromCsp(csp);
  assert.ok(nonce, "Auch Artikelseiten brauchen die Nonce-CSP");
  assert.equal(res.headers.get("x-middleware-request-x-nonce"), nonce);
  assert.equal(res.headers.get("x-middleware-request-content-security-policy"), csp);
  assert.equal(res.headers.get("x-middleware-request-x-public-lang"), "fr");
});

test("Blog-Prefetch: kein Nonce-Verfahren (RSC-Payload, CSP wuerde verworfen)", () => {
  const req = new NextRequest("https://example.test/blog", { headers: { "next-router-prefetch": "1" } });
  const res = middleware(req);
  assert.equal(res.headers.get("content-security-policy"), null, "Prefetch bekommt keine CSP");
  assert.equal(res.headers.get("x-middleware-request-x-nonce"), null, "Prefetch bekommt keine x-nonce");
  assert.equal(res.headers.get("x-middleware-request-content-security-policy"), null, "Prefetch bekommt keine Request-CSP");
});

test("Quelltext-Wache: CSP wird im Blog-Zweig auf die Request-Header gesetzt", () => {
  const root = new URL("..", import.meta.url).pathname;
  const mw = readFileSync(join(root, "middleware.ts"), "utf8");
  assert.match(mw, /requestHeaders\.set\("Content-Security-Policy", csp\)/, "Request-CSP fehlt in middleware.ts");
  assert.match(mw, /response\.headers\.set\("Content-Security-Policy", csp\)/, "Response-CSP muss bleiben");
});
