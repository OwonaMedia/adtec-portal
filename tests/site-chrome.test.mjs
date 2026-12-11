import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { extractSiteChrome } from "../lib/site-content-core.ts";
import { siteChrome } from "../lib/site-content.ts";

const root = new URL("..", import.meta.url).pathname;
const ids = readdirSync(join(root, "tenants")).filter((n) => statSync(join(root, "tenants", n)).isDirectory());
const html = (id) => readFileSync(join(root, "tenants", id, "public", "index.html"), "utf8");
const ENV = (id) => ({ ...process.env, TENANT_ID: id });

test("extractSiteChrome übernimmt Kopf- und Fusszeile, Blog ist aktiv", () => {
  for (const id of ids) {
    const chrome = extractSiteChrome(html(id), "en", "/blog?lang=en", "/blog?lang=fr");
    assert.ok(chrome, `${id} ohne Chrome`);
    assert.match(chrome.header, /class="site-header"/, `${id} Kopfzeile`);
    assert.match(chrome.header, /href="\/blog" aria-current="page"/, `${id} Blog nicht aktiv`);
    assert.match(chrome.header, /href="\/blog\?lang=en"/, `${id} EN-Link`);
    assert.match(chrome.header, /href="\/blog\?lang=fr"/, `${id} FR-Link`);
    assert.equal(chrome.header.includes('href="index.html"'), false, `${id} relative Startseite`);
    assert.equal(chrome.header.includes('src="assets/'), false, `${id} relatives Logo`);
    assert.match(chrome.header, /src="\/assets\/images\/logo\.jpg"/, `${id} Logo absolut`);
    assert.equal(chrome.header.includes("data-language"), false, `${id} Sprach-Buttons ohne JS`);
    assert.match(chrome.footer, /class="site-footer"/, `${id} Fusszeile`);
  }
});

test("extractSiteChrome auf Französisch nimmt den data-fr-Text", () => {
  for (const id of ids) {
    const chrome = extractSiteChrome(html(id), "fr", "/blog?lang=en", "/blog?lang=fr");
    assert.ok(chrome, `${id} ohne Chrome`);
    assert.match(chrome.header, /Accueil/, `${id} Startseite nicht französisch`);
    assert.match(chrome.header, /Connexion client/, `${id} Anmeldung nicht französisch`);
    assert.match(chrome.footer, /Explorer|Contact/, `${id} Fusszeile nicht französisch`);
  }
});

test("extractSiteChrome ohne Kopf- oder Fusszeile fällt auf null zurück", () => {
  assert.equal(extractSiteChrome("<html><body>ohne Chrome</body></html>", "en", "/blog?lang=en", "/blog?lang=fr"), null);
  assert.equal(extractSiteChrome("<html><body><header>ohne Fuss</header></body></html>", "en", "/blog?lang=en", "/blog?lang=fr"), null);
});

test("siteChrome liest aus der Mandanten-Startseite, unbekannter Mandant null", () => {
  for (const id of ids) {
    const chrome = siteChrome("en", "/blog?lang=en", "/blog?lang=fr", ENV(id));
    assert.ok(chrome, `${id} ohne Chrome`);
    assert.match(chrome.footer, new RegExp(id === "adtec" ? "ADTEC Construction" : "NHY Construction"), `${id} falscher Footer`);
  }
  assert.equal(siteChrome("en", "/blog?lang=en", "/blog?lang=fr", ENV("falsch")), null);
});
