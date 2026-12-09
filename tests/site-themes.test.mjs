import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { applyTheme } from "../lib/site-content-core.ts";
import { DEFAULT_THEME, THEMES, THEME_IDS, isTheme, themeById } from "../lib/site-themes.ts";

const root = new URL("..", import.meta.url).pathname;
const ids = readdirSync(join(root, "tenants")).filter((n) => statSync(join(root, "tenants", n)).isDirectory());
const html = (id, page) => readFileSync(join(root, "tenants", id, "public", `${page}.html`), "utf8");

const SAMPLE = `<!doctype html><html><head>
<meta name="theme-color" content="#1d3930">
<link rel="stylesheet" href="assets/css/style.css">
</head><body><h1 data-fr="Bonjour">Hello</h1></body></html>`;

test("es gibt 6 Stile, jeder mit Name, Beschreibung, Farbe und Mustern", () => {
  assert.deepEqual([...THEME_IDS], ["classic", "nordic", "midnight", "terracotta", "bold", "mono"]);
  assert.equal(DEFAULT_THEME, "classic");
  assert.equal(THEMES.length, 6);
  assert.equal(new Set(THEMES.map((t) => t.id)).size, 6);
  for (const t of THEMES) {
    assert.ok(t.labelEn && t.labelFr, `${t.id} ohne Name`);
    assert.ok(!/[äöüÄÖÜß]/.test(t.labelEn + t.labelFr), `${t.id} label contains German characters`);
    assert.ok(t.descriptionEn && t.descriptionFr, `${t.id} ohne Beschreibung`);
    assert.match(t.themeColor, /^#[0-9A-Fa-f]{6}$/, `${t.id} ohne theme-color`);
    assert.equal(t.swatches.length, 3, `${t.id} ohne 3 Musterfarben`);
  }
  assert.equal(themeById("classic").css, "");
  for (const t of THEMES.slice(1)) assert.ok(t.css.length > 500, `${t.id} ohne Override-CSS`);
});

test("unbekannter Stil faellt auf Klassisch zurueck", () => {
  assert.equal(isTheme("nordic"), true);
  assert.equal(isTheme("mono"), true);
  assert.equal(isTheme("pink"), false);
  assert.equal(isTheme(""), false);
  assert.equal(isTheme("CLASSIC"), false);
  assert.equal(themeById("pink").id, "classic");
  assert.equal(themeById("").id, "classic");
});

test("Theme-CSS enthaelt keine externen Schriften (CSP: nur 'self')", () => {
  for (const t of THEMES) {
    assert.equal(t.css.includes("@import"), false, `${t.id} mit @import`);
    assert.equal(t.css.includes("fonts.googleapis"), false, `${t.id} mit Google-Fonts-CSS`);
    assert.equal(t.css.includes("fonts.gstatic"), false, `${t.id} mit Google-Fonts-Dateien`);
    // Das Hero-Bild ist dieselbe Unsplash-Adresse wie im Basis-CSS; nur Schriften
    // duerfen nicht von aussen kommen (CSP: font-src 'self' data:).
    assert.equal(/font-family:[^;}]*url\(/i.test(t.css), false, `${t.id} mit Font-URL`);
    // Klammern ausgeglichen: ein kaputtes Override darf die Seite nicht zerlegen.
    const open = (t.css.match(/{/g) ?? []).length;
    const close = (t.css.match(/}/g) ?? []).length;
    assert.equal(open, close, `${t.id}: ${open} gegen ${close} Klammern`);
    if (t.css) assert.ok(t.css.includes(":root{"), `${t.id} ohne :root-Variablen`);
  }
});

test("Klassisch laesst das HTML Byte fuer Byte unveraendert", () => {
  for (const id of ids) for (const page of ["index", "services", "portfolio", "faq", "about", "contact"]) {
    assert.equal(applyTheme(html(id, page), "classic"), html(id, page), `${id}/${page}`);
  }
  assert.equal(applyTheme(SAMPLE, "classic"), SAMPLE);
});

test("applyTheme haengt den Link genau einmal hinter style.css und setzt theme-color", () => {
  for (const id of ids) for (const page of ["index", "services", "portfolio", "faq", "about", "contact"]) {
    const out = applyTheme(html(id, page), "midnight");
    assert.equal((out.match(/\/theme\/midnight/g) ?? []).length, 1, `${id}/${page} Link-Anzahl`);
    assert.ok(out.indexOf('href="assets/css/style.css"') < out.indexOf('href="/theme/midnight"'), `${id}/${page} Reihenfolge`);
    assert.ok(out.includes('<meta name="theme-color" content="#0E0E10">'), `${id}/${page} theme-color`);
    // Zweites Anwenden legt keinen zweiten Link an.
    assert.equal(applyTheme(out, "midnight"), out, `${id}/${page} doppelt angewendet`);
  }
  const out = applyTheme(SAMPLE, "nordic");
  assert.ok(out.includes('<link rel="stylesheet" href="/theme/nordic">'));
  assert.ok(out.includes('<meta name="theme-color" content="#ffffff">'));
  // Ein anderer Stil ersetzt den Link, statt einen zweiten anzuhängen.
  const switched = applyTheme(out, "terracotta");
  assert.equal((switched.match(/\/theme\//g) ?? []).length, 1, "nur ein Theme-Link");
  assert.ok(switched.includes('href="/theme/terracotta"'));
  assert.equal(switched.includes("/theme/nordic"), false);
  assert.ok(switched.includes('<meta name="theme-color" content="#F9F8F6">'));
});

test("applyTheme ohne Mandanten-CSS greift nicht ein", () => {
  const noCss = `<html><head><title>X</title></head><body>Hi</body></html>`;
  assert.equal(applyTheme(noCss, "bold"), noCss);
  const noMeta = SAMPLE.replace(/<meta name="theme-color"[^>]*>\n/, "");
  const out = applyTheme(noMeta, "mono");
  assert.ok(out.includes('href="/theme/mono"'));
  assert.equal(out.includes("theme-color"), false);
});
