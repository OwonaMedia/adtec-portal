import { db } from "./db";
import { hasDatabase } from "./blog-read";
import type { SitePage } from "./site-content-core";
import { isBlockType, type SiteBlock } from "./site-blocks-core";

// Zeilen aus site_blocks laden. Die öffentliche Auslieferung nimmt nur sichtbare
// Module; der Website-Editor braucht alle (auch ausgeblendete) in Reihenfolge.
type Row = Record<string, unknown>;

const toBlock = (r: Row): SiteBlock => ({
  id: String(r.id),
  position: Number(r.position ?? 0),
  type: isBlockType(String(r.type)) ? (String(r.type) as SiteBlock["type"]) : "text",
  visible: r.visible !== false,
  titleEn: r.title_en == null ? null : String(r.title_en),
  titleFr: r.title_fr == null ? null : String(r.title_fr),
  bodyEn: r.body_en == null ? null : String(r.body_en),
  bodyFr: r.body_fr == null ? null : String(r.body_fr),
  mediaId: r.media_id == null ? null : String(r.media_id),
  alt: r.alt == null ? null : String(r.alt),
});

export async function loadBlocks(page: SitePage): Promise<SiteBlock[]> {
  if (!hasDatabase()) return [];
  const rows = await db()`select id, position, type, visible, title_en, title_fr, body_en, body_fr, media_id, alt
    from site_blocks where page = ${page} and visible order by position asc, created_at asc`;
  return rows.map((r) => toBlock(r as Row));
}

export async function loadAllBlocks(page: SitePage): Promise<SiteBlock[]> {
  if (!hasDatabase()) return [];
  const rows = await db()`select id, position, type, visible, title_en, title_fr, body_en, body_fr, media_id, alt
    from site_blocks where page = ${page} order by position asc, created_at asc`;
  return rows.map((r) => toBlock(r as Row));
}

export async function loadBlock(id: string): Promise<(SiteBlock & { page: SitePage }) | null> {
  if (!hasDatabase()) return null;
  const rows = await db()`select id, page, position, type, visible, title_en, title_fr, body_en, body_fr, media_id, alt
    from site_blocks where id = ${id}`;
  if (!rows.length) return null;
  const r = rows[0] as Row;
  return { ...toBlock(r), page: String(r.page) as SitePage };
}
