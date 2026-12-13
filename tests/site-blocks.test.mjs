import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SITE_PAGES } from "../lib/site-content-core.ts";
import {
  applyBlocks, bodyParagraphs, checkBlockInput, isBlockType, renderBlock, renderBlocks,
} from "../lib/site-blocks-core.ts";

const root = new URL("..", import.meta.url).pathname;
const ids = readdirSync(join(root, "tenants")).filter((n) => statSync(join(root, "tenants", n)).isDirectory());
const html = (id, page) => readFileSync(join(root, "tenants", id, "public", `${page}.html`), "utf8");

const MEDIA = "123e4567-e89b-12d3-a456-426614174000";
const block = (over = {}) => ({
  id: "123e4567-e89b-12d3-a456-426614174001",
  position: 0, type: "text", visible: true,
  titleEn: null, titleFr: null, bodyEn: null, bodyFr: null, mediaId: null, alt: null,
  ...over,
});

test("ohne Module bleibt jede echte Seite Byte für Byte gleich", () => {
  for (const id of ids) for (const page of SITE_PAGES) {
    const src = html(id, page);
    assert.equal(applyBlocks(src, []), src, `${id}/${page}`);
    assert.equal(renderBlocks([]), "");
  }
});

test("Reihenfolge folgt der Position, unsichtbare Module fehlen", () => {
  const out = renderBlocks([
    block({ position: 2, bodyEn: "Third" }),
    block({ position: 0, bodyEn: "First" }),
    block({ position: 1, bodyEn: "Second", visible: false }),
  ]);
  assert.ok(out.indexOf("First") >= 0 && out.indexOf("First") < out.indexOf("Third"));
  assert.ok(!out.includes("Second"));
  assert.equal(renderBlock(block({ visible: false, bodyEn: "X" })), "");
});

test("Text-Modul: Titel und Absätze mit data-fr, Zeilen bleiben Absätze", () => {
  const out = renderBlock(block({
    titleEn: "Our yard", titleFr: "Notre chantier",
    bodyEn: "Line one\nLine two", bodyFr: "Ligne un\nLigne deux",
  }));
  assert.match(out, /<h2 data-fr="Notre chantier">Our yard<\/h2>/);
  assert.match(out, /<p data-fr="Ligne un">Line one<\/p>/);
  assert.match(out, /<p data-fr="Ligne deux">Line two<\/p>/);
  assert.equal(bodyParagraphs(null, null), "");
  // Fehlt die französische Zeile, bleibt der Absatz ohne data-fr englisch.
  assert.match(bodyParagraphs("A\nB", "Un"), /<p data-fr="Un">A<\/p><p>B<\/p>/);
});

test("Alle Nutzereingaben werden maskiert (kein HTML aus der Datenbank)", () => {
  const evil = '<script>alert("x")</script>';
  const out = renderBlock(block({ titleEn: evil, bodyEn: evil }));
  assert.ok(!out.includes("<script>"), out);
  assert.ok(out.includes("&lt;script&gt;"));
  const img = renderBlock(block({ type: "image", mediaId: MEDIA, alt: evil, titleEn: evil }));
  assert.ok(!img.includes("<script>"), img);
  assert.ok(img.includes("&lt;script&gt;"));
});

test("Bild-Module: ohne gültiges Bild leer, Bild-mit-Text fällt auf Text zurück", () => {
  assert.equal(renderBlock(block({ type: "image", mediaId: null })), "");
  assert.equal(renderBlock(block({ type: "image", mediaId: "keine-uuid" })), "");
  const only = renderBlock(block({ type: "image", mediaId: MEDIA, alt: "Yard", titleEn: "Our yard", titleFr: "Notre chantier" }));
  assert.match(only, new RegExp(`<img src="/media/${MEDIA}" alt="Yard" loading="lazy">`));
  assert.match(only, /<figcaption data-fr="Notre chantier">Our yard<\/figcaption>/);
  const degraded = renderBlock(block({ type: "image_text", mediaId: null, titleEn: "T", bodyEn: "B" }));
  assert.match(degraded, /<h2>T<\/h2>/);
  assert.ok(!degraded.includes("<img"));
  const full = renderBlock(block({ type: "image_text", mediaId: MEDIA, titleEn: "T", bodyEn: "B" }));
  assert.match(full, /site-block-grid/);
  assert.match(full, new RegExp(`/media/${MEDIA}`));
});

test("Einfügepunkt: vor </main>, sonst vor der Fusszeile, sonst vor </body>", () => {
  const b = [block({ bodyEn: "Extra" })];
  const withMain = "<body><main><p>Inhalt</p></main><footer>Fuss</footer></body>";
  const out = applyBlocks(withMain, b);
  assert.ok(out.indexOf("Extra") > out.indexOf("Inhalt") && out.indexOf("Extra") < out.indexOf("</main>"), out);
  const noMain = "<body><p>Inhalt</p><footer>Fuss</footer></body>";
  const out2 = applyBlocks(noMain, b);
  assert.ok(out2.indexOf("Extra") < out2.indexOf("<footer"), out2);
  const bare = "<html><body><p>Inhalt</p></body></html>";
  const out3 = applyBlocks(bare, b);
  assert.ok(out3.indexOf("Extra") < out3.indexOf("</body>"), out3);
  // Echte Seite: Module landen innerhalb von main, vor der Fusszeile.
  const real = applyBlocks(html(ids[0], "index"), b);
  assert.ok(real.indexOf("Extra") < real.indexOf("<footer"), "Module stehen vor der Fusszeile");
});

test("Eingabeprüfung: Typ-Whitelist, Pflichtinhalt, Länge, Steuerzeichen", () => {
  assert.equal(isBlockType("text"), true);
  assert.equal(isBlockType("video"), false);
  const raw = { titleEn: "", titleFr: "", bodyEn: "", bodyFr: "", alt: "" };
  assert.deepEqual(checkBlockInput("video", raw), { ok: false, code: "type" });
  assert.deepEqual(checkBlockInput("text", raw), { ok: false, code: "empty" });
  // Bild-Typen dürfen ohne Text bestehen (das Bild prüft die Action).
  assert.equal(checkBlockInput("image", raw).ok, true);
  const long = checkBlockInput("text", { ...raw, bodyEn: "x".repeat(4001) });
  assert.deepEqual(long, { ok: false, code: "long" });
  const chars = checkBlockInput("text", { ...raw, bodyEn: "a\u0007b" });
  assert.deepEqual(chars, { ok: false, code: "chars" });
  const ok = checkBlockInput("text", { ...raw, titleEn: "  Titel  ", bodyEn: "Zeile 1\nZeile 2" });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.titleEn, "Titel");
  assert.equal(ok.value.bodyEn, "Zeile 1\nZeile 2");
  assert.equal(ok.value.titleFr, null);
});
