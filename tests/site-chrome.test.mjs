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

function cfg(id) {
  return JSON.parse(readFileSync(join(root, "tenants", id, "config.json"), "utf8"));
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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
    // Erwartung aus der eigenen config.json des Mandanten (Rechtsname) gegen
    // die Fusszeile seiner eigenen Startseite – keine zentrale Namenstabelle.
    assert.match(chrome.footer, new RegExp(escapeRegExp(cfg(id).legalName)), `${id} falscher Footer`);
  }
  assert.equal(siteChrome("en", "/blog?lang=en", "/blog?lang=fr", ENV("falsch")), null);
});

test("Blog-Kopfzeile enthält Menü-Schalter und Nav (BlogMenuToggle hat etwas zu verdrahten)", () => {
  for (const id of ids) {
    const chrome = extractSiteChrome(html(id), "en", "/blog?lang=en", "/blog?lang=fr");
    assert.ok(chrome, `${id} ohne Chrome`);
    assert.match(chrome.header, /class="menu-toggle"/, `${id} kein Menü-Schalter`);
    assert.match(chrome.header, /id="main-nav"/, `${id} keine Nav`);
  }
});

test("NHY-Theme: Kopfzeile auf Desktop einzeilig (kein Umbruch, kein Überstand)", () => {
  const css = (id) => readFileSync(join(root, "tenants", id, "public", "assets", "css", "style.css"), "utf8");
  // Die 80px-Kopfzeile aus dem NHY-Theme darf die mobile Regel
  // (height:auto, max-width:700px) nicht schlagen, sonst läuft die
  // aufgeklappte Nav bei schmalem Fenster über den Hero.
  assert.equal(css("nhy").includes(".header-inner{height:80px}\n"), false, "nhy: 80px ausserhalb einer Desktop-Regel");
  assert.match(css("nhy"), /@media\(min-width:701px\)\{\.header-inner\{height:80px;gap:24px\}/, "nhy: 80px + engerer Abstand nur auf Desktop");
  // Desktop: Nav und Buttons umbrechen nicht (kein „Let's/talk", kein
  // „Client/login" auf zwei Zeilen); engerer Abstand schafft Platz, damit
  // alles in einer Zeile passt (NHY-Marke ist breiter als ADTEC).
  assert.match(css("nhy"), /\.header-inner \.nav\{gap:18px\}/, "nhy: Nav-Abstand Desktop");
  assert.match(css("nhy"), /\.header-inner \.header-actions\{gap:12px\}/, "nhy: Aktionen-Abstand Desktop");
  assert.match(css("nhy"), /\.header-inner \.nav a,\.header-inner \.button\{white-space:nowrap\}/, "nhy: kein Textumbruch in Nav/Buttons");
  assert.equal(css("adtec").includes(".header-inner{height:80px}"), false, "adtec: keine 80px-Regel");
  assert.equal(css("adtec").includes(".header-inner .nav{"), false, "adtec: keine Desktop-Nav-Regel");
});

test("Blog-Hero-Eyebrow steht wörtlich in Versalien (beide Sprachen)", () => {
  const page = readFileSync(join(root, "app", "blog", "page.tsx"), "utf8");
  assert.match(page, /heroEyebrow: "THE BLOG"/, "EN-Eyebrow nicht THE BLOG");
  assert.match(page, /heroEyebrow: "LE BLOG"/, "FR-Eyebrow nicht LE BLOG");
});
