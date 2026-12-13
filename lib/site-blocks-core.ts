// Frei hinzugefügte Abschnitte (Module) der öffentlichen Seiten. Reine Funktionen,
// keine Datenbank. Ein Modul ist ein eigener Abschnitt am Ende des Seiteninhalts –
// anders als die Plätze (Slots) aus site-content-core, die im Original stehen müssen.
// Sprachen wie überall auf den Seiten: Englisch im Element, Französisch in data-fr,
// der Sprachumschalter der Seite (assets/js) tauscht den Text ohne Server-Roundtrip.
// Alle Werte aus der Datenbank werden beim Rendern maskiert (kein HTML vom Owner).
import { checkText, escapeHtml } from "./site-content-core";

export const BLOCK_TYPES = ["text", "image_text", "image"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
export const isBlockType = (v: string): v is BlockType => (BLOCK_TYPES as readonly string[]).includes(v);

export const MAX_BLOCK_TITLE = 300;
export const MAX_BLOCK_BODY = 4000;
export const MAX_BLOCK_ALT = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string): boolean => UUID.test(v);

// Eine Zeile aus site_blocks, sprachneutral benannt.
export type SiteBlock = {
  id: string;
  position: number;
  type: BlockType;
  visible: boolean;
  titleEn: string | null;
  titleFr: string | null;
  bodyEn: string | null;
  bodyFr: string | null;
  mediaId: string | null;
  alt: string | null;
};

// Nur einmal vor den Modulen: enge Regeln unter .site-block, Farben und Schriften
// kommen aus den Tokens der Seite (mit Rückfallwerten für Mandanten ohne diese Tokens).
const BLOCK_STYLE =
  "<style>" +
  ".site-block-grid{display:grid;grid-template-columns:1fr 1fr;gap:40px;align-items:center}" +
  ".site-block figure{margin:0}" +
  ".site-block figcaption{margin-top:12px;color:var(--muted,#66736c);font-size:14px}" +
  "@media (max-width:800px){.site-block-grid{grid-template-columns:1fr}}" +
  "</style>";

// data-fr nur setzen, wenn es einen französischen Text gibt – sonst bleibt im
// FR-Modus der englische Text stehen (wie bei Plätzen ohne französischen Wert).
const frAttr = (fr: string | null): string => (fr ? ` data-fr="${escapeHtml(fr)}"` : "");

function titleHtml(block: SiteBlock): string {
  if (!block.titleEn && !block.titleFr) return "";
  const en = block.titleEn ?? block.titleFr ?? "";
  return `<h2${frAttr(block.titleEn ? block.titleFr : null)}>${escapeHtml(en)}</h2>`;
}

// Absatzweise rendern: Jede Zeile ein eigenes <p>, damit der Sprachumschalter
// (textContent-Tausch) die Zeilenumbrüche nicht zerstört. Französische Zeilen
// werden über die Zeilennummer zugeordnet; fehlt eine, bleibt sie englisch.
export function bodyParagraphs(bodyEn: string | null, bodyFr: string | null): string {
  if (!bodyEn && !bodyFr) return "";
  const lines = (s: string | null) => (s ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const en = lines(bodyEn);
  const fr = lines(bodyFr);
  const count = Math.max(en.length, fr.length);
  let out = "";
  for (let i = 0; i < count; i++) {
    const text = en[i] ?? fr[i];
    if (!text) continue;
    out += `<p${en[i] && fr[i] ? frAttr(fr[i]) : ""}>${escapeHtml(text)}</p>`;
  }
  return out;
}

function imageHtml(block: SiteBlock): string {
  if (!block.mediaId || !isUuid(block.mediaId)) return "";
  return `<img src="/media/${block.mediaId}" alt="${escapeHtml(block.alt ?? "")}" loading="lazy">`;
}

// Rendert ein Modul. Unsichtbare Module und Bild-Module ohne gültiges Bild
// ergeben eine leere Zeichenkette. Ein Bild-mit-Text-Modul ohne gültiges Bild
// fällt auf seinen Text zurück, statt leer zu erscheinen.
export function renderBlock(block: SiteBlock): string {
  if (!block.visible) return "";
  if (block.type === "text") {
    const inner = titleHtml(block) + bodyParagraphs(block.bodyEn, block.bodyFr);
    if (!inner) return "";
    return `<section class="section site-block"><div class="container">${inner}</div></section>`;
  }
  if (block.type === "image") {
    const img = imageHtml(block);
    if (!img) return "";
    const caption = block.titleEn || block.titleFr
      ? `<figcaption${frAttr(block.titleEn ? block.titleFr : null)}>${escapeHtml(block.titleEn ?? block.titleFr ?? "")}</figcaption>`
      : "";
    return `<section class="section site-block"><div class="container"><figure>${img}${caption}</figure></div></section>`;
  }
  // image_text
  const img = imageHtml(block);
  const text = titleHtml(block) + bodyParagraphs(block.bodyEn, block.bodyFr);
  if (!img && !text) return "";
  if (!img) return `<section class="section site-block"><div class="container">${text}</div></section>`;
  if (!text) return `<section class="section site-block"><div class="container"><figure>${img}</figure></div></section>`;
  return `<section class="section site-block"><div class="container site-block-grid"><div>${img}</div><div>${text}</div></div></section>`;
}

// Alle sichtbaren Module in Positionsreihenfolge. Ohne Module kommt "" zurück.
export function renderBlocks(blocks: SiteBlock[]): string {
  const ordered = [...blocks].sort((a, b) => a.position - b.position);
  const parts = ordered.map(renderBlock).filter(Boolean);
  if (!parts.length) return "";
  return BLOCK_STYLE + parts.join("");
}

// Fügt die Module ans Ende des Seiteninhalts ein: vor </main>, sonst vor der
// Fusszeile, sonst vor </body>. Ohne Einfügepunkt oder ohne Module bleibt das
// HTML unverändert.
export function applyBlocks(html: string, blocks: SiteBlock[]): string {
  const markup = renderBlocks(blocks);
  if (!markup) return html;
  const main = html.search(/<\/main>/i);
  if (main >= 0) return html.slice(0, main) + markup + html.slice(main);
  const footer = html.search(/<footer\b/i);
  if (footer >= 0) return html.slice(0, footer) + markup + html.slice(footer);
  const body = html.search(/<\/body>/i);
  if (body >= 0) return html.slice(0, body) + markup + html.slice(body);
  return html;
}

// Eingaben aus dem Modul-Formular. Titel einzeilig (checkText wie bei Plätzen),
// Fliesstext behält Zeilenumbrüche, wird aber sonst genauso geprüft.
export type BlockInput = {
  titleEn: string | null;
  titleFr: string | null;
  bodyEn: string | null;
  bodyFr: string | null;
  alt: string | null;
};

export type BlockCheck = { ok: true; value: BlockInput } | { ok: false; code: "empty" | "long" | "chars" | "type" };

function checkBody(raw: string): { ok: true; value: string | null } | { ok: false; code: "long" | "chars" } {
  const value = raw.replace(/\r\n?/g, "\n").trim();
  if (!value) return { ok: true, value: null };
  if (value.length > MAX_BLOCK_BODY) return { ok: false, code: "long" };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return { ok: false, code: "chars" };
  return { ok: true, value };
}

function optText(raw: string, max: number): { ok: true; value: string | null } | { ok: false; code: "long" | "chars" } {
  if (!raw.trim()) return { ok: true, value: null };
  const checked = checkText(raw, max);
  if (!checked.ok) return checked.code === "empty" ? { ok: true, value: null } : { ok: false, code: checked.code };
  return { ok: true, value: checked.value };
}

// type muss schon geprüft sein (isBlockType). Ein Text-Modul braucht Titel oder
// Text in mindestens einer Sprache; bei den Bild-Typen prüft die Action das Bild.
export function checkBlockInput(type: string, raw: {
  titleEn: string; titleFr: string; bodyEn: string; bodyFr: string; alt: string;
}): BlockCheck {
  if (!isBlockType(type)) return { ok: false, code: "type" };
  const titleEn = optText(raw.titleEn, MAX_BLOCK_TITLE);
  if (!titleEn.ok) return titleEn;
  const titleFr = optText(raw.titleFr, MAX_BLOCK_TITLE);
  if (!titleFr.ok) return titleFr;
  const alt = optText(raw.alt, MAX_BLOCK_ALT);
  if (!alt.ok) return alt;
  const bodyEn = checkBody(raw.bodyEn);
  if (!bodyEn.ok) return bodyEn;
  const bodyFr = checkBody(raw.bodyFr);
  if (!bodyFr.ok) return bodyFr;
  const value: BlockInput = {
    titleEn: titleEn.value, titleFr: titleFr.value,
    bodyEn: bodyEn.value, bodyFr: bodyFr.value, alt: alt.value,
  };
  if (type === "text" && !value.titleEn && !value.titleFr && !value.bodyEn && !value.bodyFr) {
    return { ok: false, code: "empty" };
  }
  return { ok: true, value };
}
