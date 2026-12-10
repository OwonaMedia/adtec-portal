import test from "node:test";
import assert from "node:assert/strict";
import {
  checkBody,
  excerptFromBody,
  insertServiceCard,
  listServices,
  serviceBySlug,
  serviceCardHtml,
  servicesOf,
  translateBody,
} from "../lib/blog-admin.ts";
import { THEMES } from "../lib/site-themes.ts";

const env = { DEEPSEEK_API_KEY: "test-key-12345678" };
const reply = (content, ok = true) => async () => ({
  ok,
  status: ok ? 200 : 500,
  text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
});

const SERVICES_HTML = `<div class="cards">
<article class="service-card"><span class="number">01 /</span><h3 data-fr="Construction de maisons">House construction</h3><p data-fr="De votre idée à la réalisation.">From your idea to completion.</p></article>
<article class="service-card"><span class="number">02 /</span><h3 data-fr="Rénovation de maisons">House renovations</h3><p data-fr="Modernisez votre maison.">Refresh your home.</p></article>
</div>`;

test("Leistungen kommen aus der Services-Seite, je Sprache ein Name", () => {
  const services = listServices(SERVICES_HTML);
  assert.equal(services.length, 2);
  assert.equal(services[0].slug, "house-construction");
  assert.equal(services[0].nameEn, "House construction");
  assert.equal(services[0].nameFr, "Construction de maisons");
  assert.equal(services[0].descEn, "From your idea to completion.");
  assert.equal(serviceBySlug(services, "house-renovations")?.nameFr, "Rénovation de maisons");
  assert.equal(serviceBySlug(services, "pink"), null);
  assert.equal(serviceBySlug(services, null), null);
});

test("beide Mandanten haben 6 Leistungen aus ihrer Services-Seite", () => {
  for (const tenant of ["adtec", "nhy"]) {
    const services = servicesOf({ TENANT_ID: tenant });
    assert.equal(services.length, 6, tenant);
    assert.ok(services.every((s) => s.nameEn && s.nameFr && s.slug));
  }
});

test("Angebots-Karte steht in der Mitte des Beitrags", () => {
  const services = listServices(SERVICES_HTML);
  const card = serviceCardHtml(services[0], "en");
  assert.match(card, /House construction/);
  assert.match(card, /href="\/services.html"/);
  assert.match(serviceCardHtml(services[0], "fr"), /Construction de maisons/);
  const body = "<p>One</p><p>Two</p><p>Three</p><p>Four</p>";
  const out = insertServiceCard(body, services[0], "en");
  assert.equal(out.indexOf("service-embed") > out.indexOf("<p>Two</p>"), true);
  assert.equal(out.indexOf("service-embed") < out.indexOf("<p>Three</p>"), true);
  assert.equal(insertServiceCard(body, null, "en"), body);
  assert.equal(insertServiceCard("<p>Only</p>", services[0], "en"), "<p>Only</p>" + card);
  assert.equal(insertServiceCard("plain text", services[0], "en"), "plain text" + card);
});

test("Beitragstext behaelt Zeilenumbrueche, leere und zu lange Texte fallen weg", () => {
  const checked = checkBody("First\n\nSecond");
  assert.equal(checked.ok, true);
  if (checked.ok) assert.equal(checked.value, "First\n\nSecond");
  assert.equal(checkBody("").ok, false);
  assert.equal(checkBody("x".repeat(12001)).ok, false);
  assert.equal(checkBody("a\u0000b").ok, false);
});

test("Kurzbeschreibung kommt aus dem ersten Absatz ohne Markdown", () => {
  assert.equal(excerptFromBody("## Title\n\nFirst paragraph here.\n\nSecond."), "First paragraph here.");
  assert.equal(excerptFromBody("Read [our guide](https://example.com) now."), "Read our guide now.");
});

test("Beitragstext wird zeilenweise uebersetzt, Markdown-Zeichen bleiben", async () => {
  const fetchImpl = reply('{"text": "Bonjour le monde"}');
  const out = await translateBody("## Hello world\n\nHello world", "en", "fr", env, fetchImpl);
  assert.equal(out.translated, true);
  assert.equal(out.body, "## Bonjour le monde\n\nBonjour le monde");
});

test("eine Zeile ohne Uebersetzung bleibt in der Ausgangssprache", async () => {
  const out = await translateBody("Hello", "en", "fr", env, reply('{"text": "Bonjour"}', false));
  assert.equal(out.translated, false);
  assert.equal(out.body, "Hello");
});

test("jeder Stil ausser Klassisch faerbt auch den Blog", () => {
  for (const theme of THEMES) {
    if (theme.id === "classic") {
      assert.equal(theme.css, "");
      continue;
    }
    assert.match(theme.css, /--bg:/, `${theme.id} ohne Blog-Hintergrund`);
    assert.match(theme.css, /--card:/, `${theme.id} ohne Blog-Karte`);
    assert.match(theme.css, /--accent:/, `${theme.id} ohne Blog-Akzent`);
  }
});
