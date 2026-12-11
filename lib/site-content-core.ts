// Editierbare Plätze der öffentlichen Seiten. Reine Funktionen, keine Datenbank.
// Ein Platz ist ein Text mit data-fr (Englisch im Element, Französisch im Attribut), ein Bild
// oder Titel und Beschreibung im Kopf der Seite. Der Schlüssel kommt aus dem Originaltext, nicht
// aus der Position. Ein Umbau der Seite verschiebt deshalb keine Änderungen.
import { createHash } from "node:crypto";
import { themeById, type SiteTheme, type ThemeId } from "./site-themes";

export const SITE_PAGES = ["index", "services", "portfolio", "faq", "about", "contact"] as const;
export type SitePage = (typeof SITE_PAGES)[number];
export const isSitePage = (v: string): v is SitePage => (SITE_PAGES as readonly string[]).includes(v);

export type TextSlot = { kind: "text"; slot: string; en: string; fr: string };
export type ImageSlot = { kind: "image"; slot: string; src: string; alt: string };
export type MetaSlot = { kind: "meta"; slot: "m_title" | "m_description"; en: string };
export type Slot = TextSlot | ImageSlot | MetaSlot;

// Eine Zeile aus site_content.
export type Override = { slot: string; lang: "en" | "fr" | "all"; value: string | null; mediaId: string | null };

export const MAX_TEXT = 2000;
export const MAX_META_DESCRIPTION = 400;
export const MAX_IMAGE_BYTES = 3_500_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const hash = (kind: string, raw: string): string =>
  createHash("sha1").update(`${kind}:${raw}`).digest("hex").slice(0, 8);

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Blatt-Elemente mit data-fr: kein weiteres Tag im Inhalt.
const TEXT_RE = /<([a-z][a-z0-9]*)\b([^>]*?)\bdata-fr="([^"]*)"([^>]*)>([^<]*)<\/\1>/gi;
const IMG_RE = /<img\b[^>]*>/gi;
const TITLE_RE = /<title>([^<]*)<\/title>/i;
const DESC_RE = /<meta\b[^>]*\bname="description"[^>]*>/i;

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}="([^"]*)"`, "i").exec(tag);
  return m ? m[1] : null;
}

export function extractSlots(html: string): Slot[] {
  const out: Slot[] = [];
  const seen = new Set<string>();
  const add = (s: Slot) => {
    if (seen.has(s.slot)) return;
    seen.add(s.slot);
    out.push(s);
  };
  const title = TITLE_RE.exec(html);
  if (title) add({ kind: "meta", slot: "m_title", en: decodeEntities(title[1]) });
  const desc = DESC_RE.exec(html);
  const descText = desc ? attr(desc[0], "content") : null;
  if (descText !== null) add({ kind: "meta", slot: "m_description", en: decodeEntities(descText) });
  for (const m of html.matchAll(TEXT_RE)) {
    const en = m[5];
    if (!en.trim()) continue;
    add({ kind: "text", slot: `t_${hash("t", en)}`, en: decodeEntities(en), fr: decodeEntities(m[3]) });
  }
  for (const m of html.matchAll(IMG_RE)) {
    const src = attr(m[0], "src");
    if (!src) continue;
    add({ kind: "image", slot: `i_${hash("i", src)}`, src: decodeEntities(src), alt: decodeEntities(attr(m[0], "alt") ?? "") });
  }
  return out;
}

export type Effective = {
  text: Record<string, { en: string; fr: string }>;
  meta: Record<string, string>;
  image: Record<string, { src: string; alt: string }>;
};

// Was die Seite heute zeigt: Original, wo kein Override liegt.
export function effectiveValues(slots: Slot[], overrides: Override[]): Effective {
  const out: Effective = { text: {}, meta: {}, image: {} };
  const by = new Map<string, Override>();
  for (const o of overrides) by.set(`${o.slot}|${o.lang}`, o);
  for (const s of slots) {
    if (s.kind === "text") {
      out.text[s.slot] = { en: by.get(`${s.slot}|en`)?.value ?? s.en, fr: by.get(`${s.slot}|fr`)?.value ?? s.fr };
    } else if (s.kind === "meta") {
      out.meta[s.slot] = by.get(`${s.slot}|en`)?.value ?? s.en;
    } else {
      const o = by.get(`${s.slot}|all`);
      out.image[s.slot] = {
        src: o?.mediaId && UUID.test(o.mediaId) ? `/media/${o.mediaId}` : s.src,
        alt: o?.value ?? s.alt,
      };
    }
  }
  return out;
}

// Wendet Overrides auf das Original-HTML an. Ohne Overrides kommt dasselbe HTML zurück.
export function applyOverrides(html: string, overrides: Override[]): string {
  if (!overrides.length) return html;
  const by = new Map<string, Override>();
  for (const o of overrides) by.set(`${o.slot}|${o.lang}`, o);
  const val = (slot: string, lang: "en" | "fr" | "all") => by.get(`${slot}|${lang}`)?.value ?? null;

  let out = html.replace(TEXT_RE, (whole, tag: string, before: string, fr: string, after: string, en: string) => {
    if (!en.trim()) return whole;
    const slot = `t_${hash("t", en)}`;
    const newEn = val(slot, "en");
    const newFr = val(slot, "fr");
    if (newEn === null && newFr === null) return whole;
    return `<${tag}${before}data-fr="${newFr === null ? fr : escapeHtml(newFr)}"${after}>${newEn === null ? en : escapeHtml(newEn)}</${tag}>`;
  });

  out = out.replace(IMG_RE, (tag) => {
    const src = attr(tag, "src");
    if (!src) return tag;
    const o = by.get(`i_${hash("i", src)}|all`);
    if (!o) return tag;
    let next = tag;
    if (o.mediaId && UUID.test(o.mediaId)) next = next.replace(/\bsrc="[^"]*"/i, `src="/media/${o.mediaId}"`);
    if (o.value !== null) {
      next = /\balt="[^"]*"/i.test(next)
        ? next.replace(/\balt="[^"]*"/i, `alt="${escapeHtml(o.value)}"`)
        : next.replace(/^<img\b/i, `<img alt="${escapeHtml(o.value)}"`);
    }
    return next;
  });

  const newTitle = val("m_title", "en");
  if (newTitle !== null) out = out.replace(TITLE_RE, `<title>${escapeHtml(newTitle)}</title>`);
  const newDesc = val("m_description", "en");
  if (newDesc !== null) {
    out = out.replace(DESC_RE, (tag) => tag.replace(/\bcontent="[^"]*"/i, `content="${escapeHtml(newDesc)}"`));
  }
  return out;
}

export type TextCheck = { ok: true; value: string } | { ok: false; code: "empty" | "long" | "chars" };

// Sprache umschalten ohne JavaScript: Nimmt für fr den Text aus data-fr
// (derselbe Mechanismus wie im statischen Skript, nur serverseitig).
// Für en kommt das Original unverändert zurück.
export function applyLanguage(html: string, lang: "en" | "fr"): string {
  if (lang !== "fr") return html;
  return html.replace(TEXT_RE, (whole, tag: string, before: string, fr: string, after: string, en: string) => {
    if (!en.trim() || !fr) return whole;
    return `<${tag}${before}data-fr="${fr}"${after}>${fr}</${tag}>`;
  });
}

// Hängt das Theme-CSS hinter das Mandanten-CSS und setzt die theme-color.
// Klassisch (kein Override) oder ein HTML ohne Mandanten-CSS kommt unverändert zurück.
export function applyTheme(html: string, theme: ThemeId | SiteTheme): string {
  const t = typeof theme === "string" ? themeById(theme) : theme;
  if (!t.css) return html;
  const link = /<link\b[^>]*href="assets\/css\/style\.css"[^>]*>/i.exec(html);
  if (!link) return html;
  // renderPage läuft immer auf dem Original, aber doppelt darf der Link nie stehen.
  // Steht schon ein Theme-Link da, wird er ersetzt statt ein zweiter angehängt.
  const existing = /\/theme\/[a-z]+/.exec(html);
  if (existing) return html.replace(existing[0], `/theme/${t.id}`).replace(
    /<meta\b[^>]*name="theme-color"[^>]*>/i,
    (tag) => tag.replace(/\bcontent="[^"]*"/i, `content="${t.themeColor}"`),
  );
  const out = html.replace(link[0], `${link[0]}<link rel="stylesheet" href="/theme/${t.id}">`);
  return out.replace(
    /<meta\b[^>]*name="theme-color"[^>]*>/i,
    (tag) => tag.replace(/\bcontent="[^"]*"/i, `content="${t.themeColor}"`),
  );
}


// Eingaben aus dem Formular. Kein HTML: Zeichen werden beim Ausliefern maskiert.
export function checkText(raw: string, max = MAX_TEXT): TextCheck {
  const value = raw.replace(/\r\n?/g, "\n").trim();
  if (!value) return { ok: false, code: "empty" };
  if (value.length > max) return { ok: false, code: "long" };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return { ok: false, code: "chars" };
  // Die Seiten zeigen Text in einer Zeile. Zeilenumbrüche werden zu Leerzeichen.
  return { ok: true, value: value.replace(/\s*\n\s*/g, " ") };
}

// Dateikopf entscheidet, nicht der Name.
export function detectImage(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length < 32) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((v, i) => b[i] === v)) return "image/png";
  const ascii = (from: number, s: string) => [...s].every((c, i) => b[from + i] === c.charCodeAt(0));
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  return null;
}

// Kopf- und Fusszeile der Website für den Blog (derselbe Stand wie auf den
// statischen Seiten). build_blog.py (site_chrome) macht es genauso – Header
// und Footer werden aus index.html übernommen, damit der Blog immer zur
// Website passt. Reine Zeichenketten-Funktion, kein Dateizugriff.
export type SiteChrome = { header: string; footer: string };

export function extractSiteChrome(html: string, lang: "en" | "fr", enUrl: string, frUrl: string): SiteChrome | null {
  const take = (tag: "header" | "footer"): string | null => {
    const start = html.indexOf(`<${tag}`);
    if (start < 0) return null;
    const end = html.indexOf(`</${tag}>`, start);
    if (end < 0) return null;
    return html.slice(start, end + `</${tag}>`.length);
  };
  let header = take("header");
  let footer = take("footer");
  if (!header || !footer) return null;
  // Relative Adressen absolut machen (auf /blog hiesse href="index.html"
  // sonst /blog/index.html). Externe Links bleiben, wie sie sind.
  const absolutize = (markup: string) =>
    markup.replace(/((?:href|src)=")(?!https?:|mailto:|#|\/|data:)([^"]*)"/gi, `$1/$2"`);
  header = absolutize(header);
  footer = absolutize(footer);
  // Die aktive Seite ist der Blog, nicht die Startseite.
  header = header.replace(' aria-current="page"', "");
  header = header.replace('<a href="/blog"', '<a href="/blog" aria-current="page"');
  // Sprachumschalter ohne JavaScript: Anker statt Buttons (script.js läuft
  // auf /blog nicht – CSP-Nonce, kein Inline-Skript).
  const langDiv = /<div class="language"[^>]*>.*?<\/div>/s.exec(header);
  if (!langDiv) return null;
  const link = (url: string, code: "en" | "fr") =>
    `<a href="${url}" lang="${code}"${lang === code ? ' aria-current="true"' : ""}>${code.toUpperCase()}</a>`;
  header = header.replace(
    langDiv[0],
    `<div class="language" aria-label="Language">${link(enUrl, "en")}<span>/</span>${link(frUrl, "fr")}</div>`,
  );
  return { header: applyLanguage(header, lang), footer: applyLanguage(footer, lang) };
}

