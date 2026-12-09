import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "./db";
import { hasDatabase } from "./blog-read";
import { tenantIdFrom } from "./tenant";
import { applyOverrides, extractSlots, isSitePage, type Override, type Slot, type SitePage } from "./site-content-core";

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

// Öffentliche Auslieferung. Ein Datenbankfehler zeigt das Original, nie eine leere Seite.
export async function renderPage(page: string): Promise<string | null> {
  if (!isSitePage(page)) return null;
  const html = readOriginal(page);
  try {
    return applyOverrides(html, await loadOverrides(page));
  } catch {
    return html;
  }
}

export function slotsOf(page: SitePage): Slot[] {
  return extractSlots(readOriginal(page));
}
