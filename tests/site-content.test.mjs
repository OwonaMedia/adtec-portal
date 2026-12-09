import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  SITE_PAGES, applyOverrides, checkText, decodeEntities, detectImage, effectiveValues, escapeHtml, extractSlots,
} from "../lib/site-content-core.ts";

const root = new URL("..", import.meta.url).pathname;
const ids = readdirSync(join(root, "tenants")).filter((n) => statSync(join(root, "tenants", n)).isDirectory());
const html = (id, page) => readFileSync(join(root, "tenants", id, "public", `${page}.html`), "utf8");

const SAMPLE = `<!doctype html><html><head><title>Shop &amp; Co</title>
<meta name="description" content="Old description">
</head><body>
<h1 class="big" data-fr="Bonjour">Hello</h1>
<p data-fr="Salut &amp; merci">Hi &amp; thanks</p>
<a href="x.html" data-fr="Accueil">Hello</a>
<img src="assets/images/a.jpg" alt="Old alt" loading="lazy">
<img src="https://images.example.test/b.jpg?a=1&amp;b=2" alt="B">
<div data-fr="nested"><span>no leaf</span></div>
</body></html>`;

test("jede Seite beider Mandanten hat editierbare Texte, Bilder und Meta", () => {
  for (const id of ids) {
    for (const page of SITE_PAGES) {
      const slots = extractSlots(html(id, page));
      assert.ok(slots.some((s) => s.kind === "text"), `${id}/${page} ohne Text`);
      assert.ok(slots.some((s) => s.kind === "meta" && s.slot === "m_title"), `${id}/${page} ohne Titel`);
      assert.ok(slots.some((s) => s.kind === "image"), `${id}/${page} ohne Bild`);
      assert.equal(new Set(slots.map((s) => s.slot)).size, slots.length, `${id}/${page} doppelte Schluessel`);
    }
  }
});

test("ohne Overrides bleibt das HTML Byte fuer Byte gleich", () => {
  for (const id of ids) for (const page of SITE_PAGES) {
    const src = html(id, page);
    assert.equal(applyOverrides(src, []), src);
  }
  assert.equal(applyOverrides(SAMPLE, []), SAMPLE);
});

test("Schluessel haengen am Originaltext, nicht an der Position", () => {
  const a = extractSlots(SAMPLE);
  const b = extractSlots(`<p>vorher</p>\n${SAMPLE}`);
  assert.deepEqual(a.map((s) => s.slot), b.map((s) => s.slot));
  const hello = a.find((s) => s.kind === "text" && s.en === "Hello");
  assert.ok(hello);
  // Der Titel "Hello" in zwei Elementen ist ein Platz, nicht zwei.
  assert.equal(a.filter((s) => s.kind === "text" && s.en === "Hello").length, 1);
  assert.equal(a.some((s) => s.kind === "text" && s.en === "no leaf"), false);
  assert.equal(a.find((s) => s.kind === "meta" && s.slot === "m_title").en, "Shop & Co");
  assert.equal(a.find((s) => s.kind === "text" && s.en.startsWith("Hi")).en, "Hi & thanks");
});

test("Text wird in Englisch und Franzoesisch ersetzt, ueberall wo er vorkommt", () => {
  const slot = extractSlots(SAMPLE).find((s) => s.kind === "text" && s.en === "Hello").slot;
  const out = applyOverrides(SAMPLE, [
    { slot, lang: "en", value: "Welcome <b>& more</b>", mediaId: null },
    { slot, lang: "fr", value: 'Bienvenue "ici"', mediaId: null },
  ]);
  assert.ok(out.includes('<h1 class="big" data-fr="Bienvenue &quot;ici&quot;">Welcome &lt;b&gt;&amp; more&lt;/b&gt;</h1>'));
  assert.ok(out.includes('<a href="x.html" data-fr="Bienvenue &quot;ici&quot;">Welcome &lt;b&gt;&amp; more&lt;/b&gt;</a>'));
  assert.equal(out.includes("<b>"), false);
});

test("nur Franzoesisch geaendert laesst das Englische stehen", () => {
  const slot = extractSlots(SAMPLE).find((s) => s.kind === "text" && s.en.startsWith("Hi")).slot;
  const out = applyOverrides(SAMPLE, [{ slot, lang: "fr", value: "Coucou", mediaId: null }]);
  assert.ok(out.includes('<p data-fr="Coucou">Hi &amp; thanks</p>'));
});

test("Bild und Alternativtext werden ersetzt, fremde Bilder nicht", () => {
  const imgs = extractSlots(SAMPLE).filter((s) => s.kind === "image");
  assert.equal(imgs.length, 2);
  assert.equal(imgs[1].src, "https://images.example.test/b.jpg?a=1&b=2");
  const id = "123e4567-e89b-42d3-a456-426614174000";
  const out = applyOverrides(SAMPLE, [{ slot: imgs[0].slot, lang: "all", value: 'New "alt"', mediaId: id }]);
  assert.ok(out.includes(`<img src="/media/${id}" alt="New &quot;alt&quot;" loading="lazy">`));
  assert.ok(out.includes('<img src="https://images.example.test/b.jpg?a=1&amp;b=2" alt="B">'));
  const onlyAlt = applyOverrides(SAMPLE, [{ slot: imgs[0].slot, lang: "all", value: "Just alt", mediaId: null }]);
  assert.ok(onlyAlt.includes('src="assets/images/a.jpg" alt="Just alt"'));
});

test("eine ungueltige Medien-ID wird nie in die Seite geschrieben", () => {
  const img = extractSlots(SAMPLE).find((s) => s.kind === "image");
  const out = applyOverrides(SAMPLE, [{ slot: img.slot, lang: "all", value: null, mediaId: '"><script>x</script>' }]);
  assert.equal(out, SAMPLE);
});

test("Titel und Beschreibung werden ersetzt und maskiert", () => {
  const out = applyOverrides(SAMPLE, [
    { slot: "m_title", lang: "en", value: "A & B <i>", mediaId: null },
    { slot: "m_description", lang: "en", value: 'Say "hi"', mediaId: null },
  ]);
  assert.ok(out.includes("<title>A &amp; B &lt;i&gt;</title>"));
  assert.ok(out.includes('content="Say &quot;hi&quot;"'));
});

test("effectiveValues zeigt Override oder Original", () => {
  const slots = extractSlots(SAMPLE);
  const t = slots.find((s) => s.kind === "text" && s.en === "Hello");
  const i = slots.find((s) => s.kind === "image");
  const id = "123e4567-e89b-42d3-a456-426614174000";
  const eff = effectiveValues(slots, [
    { slot: t.slot, lang: "en", value: "Hey", mediaId: null },
    { slot: i.slot, lang: "all", value: null, mediaId: id },
  ]);
  assert.deepEqual(eff.text[t.slot], { en: "Hey", fr: "Bonjour" });
  assert.deepEqual(eff.image[i.slot], { src: `/media/${id}`, alt: "Old alt" });
  assert.equal(eff.meta.m_title, "Shop & Co");
});

test("Texteingabe: leer, zu lang, Steuerzeichen, Zeilenumbrueche", () => {
  assert.deepEqual(checkText("   "), { ok: false, code: "empty" });
  assert.deepEqual(checkText("x".repeat(2001)), { ok: false, code: "long" });
  assert.deepEqual(checkText("x".repeat(401), 400), { ok: false, code: "long" });
  assert.deepEqual(checkText("a\u0000b"), { ok: false, code: "chars" });
  assert.deepEqual(checkText("  one\r\n two\nthree "), { ok: true, value: "one two three" });
});

test("Bildformat wird am Dateikopf erkannt", () => {
  const pad = (head) => Uint8Array.from([...head, ...new Array(40).fill(0)]);
  assert.equal(detectImage(pad([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(detectImage(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  const webp = pad([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")]);
  assert.equal(detectImage(webp), "image/webp");
  assert.equal(detectImage(pad([...Buffer.from("<svg onload=x>")])), null);
  assert.equal(detectImage(pad([...Buffer.from("%PDF-1.7")])), null);
  assert.equal(detectImage(Uint8Array.from([0xff, 0xd8, 0xff])), null);
});

test("Entities: Rundlauf", () => {
  assert.equal(decodeEntities("a &amp; b &lt;c&gt; &#39;d&#39; &#x41;"), "a & b <c> 'd' A");
  assert.equal(decodeEntities(escapeHtml('<a href="x">&</a>')), '<a href="x">&</a>');
});

test("Migration und Seitenliste passen zusammen", () => {
  const sql = readFileSync(join(root, "migrations", "0025_site_content.sql"), "utf8");
  assert.match(sql, /create table site_content/);
  const cfg = readFileSync(join(root, "next.config.mjs"), "utf8");
  for (const p of SITE_PAGES) assert.ok(cfg.includes(p), `next.config.mjs kennt ${p} nicht`);
});
