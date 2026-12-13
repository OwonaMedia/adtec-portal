import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "./db";
import { hasDatabase } from "./blog-read";
import { tenantIdFrom } from "./tenant";
import { applyOverrides, applyTheme, extractSiteChrome, extractSlots, isSitePage, type Override, type Slot, type SitePage } from "./site-content-core";
import { applyBlocks } from "./site-blocks-core";
import { loadBlocks } from "./site-blocks";
import { DEFAULT_THEME, isTheme, type ThemeId } from "./site-themes";

// Das Original liegt unter tenants/<id>/public/. next.config.mjs legt es in den Trace der Routen.
export function readOriginal(page: SitePage, env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string {
  const id = tenantIdFrom(env);
  return readFileSync(join(cwd, "tenants", id, "public", `${page}.html`), "utf8");
}

export async function loadOverrides(page: SitePage): Promise<Override[]> {
  if (!hasDatabase()) return [];
  const rows = await db()`select slot, lang, value, media_id from site_content where page = ${page}`;
  return rows.map((r) => ({
    slot: String(r.slot),
    lang: r.lang as Override["lang"],
    value: r.value === null || r.value === undefined ? null : String(r.value),
    mediaId: r.media_id ? String(r.media_id) : null,
  }));
}

// Gewählter Website-Stil aus site_settings (key = 'theme').
// Fehlt die Zeile oder die Datenbank, gilt der Standard – nie eine leere Seite.
export async function loadTheme(): Promise<ThemeId> {
  if (!hasDatabase()) return DEFAULT_THEME;
  try {
    const rows = await db()`select value from site_settings where key = 'theme'`;
    const v = rows.length ? String(rows[0].value) : "";
    return isTheme(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

// Öffentliche Auslieferung. Ein Datenbankfehler zeigt das Original, nie eine leere Seite.
// Module (site_blocks) kommen ans Ende des Seiteninhalts; ohne Module oder bei einem
// Fehler an ihnen bleibt die Seite exakt wie bisher (der Fehler führt ins catch).
export async function renderPage(page: string): Promise<string | null> {
  if (!isSitePage(page)) return null;
  const html = readOriginal(page);
  try {
    const withOverrides = applyOverrides(html, await loadOverrides(page));
    const withBlocks = applyBlocks(withOverrides, await loadBlocks(page));
    return applyTheme(withBlocks, await loadTheme());
  } catch {
    return html;
  }
}

export function slotsOf(page: SitePage): Slot[] {
  return extractSlots(readOriginal(page));
}

// Kopf- und Fusszeile für den Blog aus der Startseite des Mandanten
// (siehe extractSiteChrome). Schlägt das Auslesen fehl, kommt null zurück –
// BlogChrome fällt dann auf den bisherigen einfachen Kopf zurück, nie auf
// eine leere Seite.
export function siteChrome(lang: "en" | "fr", enUrl: string, frUrl: string, env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): { header: string; footer: string } | null {
  let html: string;
  try {
    html = readOriginal("index", env, cwd);
  } catch {
    return null;
  }
  return extractSiteChrome(html, lang, enUrl, frUrl);
}

