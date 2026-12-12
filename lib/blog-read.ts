import { db, withDbRetry } from "./db";

export type BlogRow = {
  id: string;
  slug: string;
  lang: string;
  title: string;
  excerpt: string | null;
  bodyHtml: string;
  coverImageUrl: string | null;
  publishedAt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  authorName: string;
  authorUrl: string | null;
  authorRole: string | null;
  categoryEn: string | null;
  categoryFr: string | null;
  videoUrl: string | null;
  serviceSlug: string | null;
};

export function pickLang(value: string | undefined): "en" | "fr" {
  return value === "fr" ? "fr" : "en";
}

export function hasDatabase(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean((env.DATABASE_URL ?? "").trim());
}

function iso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mapRow(row: Record<string, unknown>, withBody: boolean): BlogRow {
  return {
    id: String(row.id ?? ""),
    slug: String(row.slug),
    lang: String(row.lang),
    title: String(row.title),
    excerpt: row.excerpt ? String(row.excerpt) : null,
    bodyHtml: withBody ? String(row.body_html ?? "") : "",
    coverImageUrl: row.cover_image_url ? String(row.cover_image_url) : null,
    publishedAt: iso(row.published_at),
    seoTitle: row.seo_title ? String(row.seo_title) : null,
    seoDescription: row.seo_description ? String(row.seo_description) : null,
    authorName: String(row.author_name),
    authorUrl: row.author_url ? String(row.author_url) : null,
    authorRole: row.author_role ? String(row.author_role) : null,
    categoryEn: row.category_en ? String(row.category_en) : null,
    categoryFr: row.category_fr ? String(row.category_fr) : null,
    videoUrl: typeof row.video_url === "string" && row.video_url.startsWith("https://") ? row.video_url : null,
    serviceSlug: row.service_slug ? String(row.service_slug) : null,
  };
}

export async function listPublished(): Promise<BlogRow[]> {
  if (!hasDatabase()) return [];
  // Ein kurzer Verbindungsfehler (z. B. CONNECT_TIMEOUT) bekommt genau einen
  // zweiten Versuch, bevor /blog die Fehlermeldung zeigt.
  const rows = await withDbRetry(() => db()`select p.id, p.slug, p.lang, p.title, p.excerpt, p.cover_image_url, p.published_at,
      p.seo_title, p.seo_description, p.author_name, p.author_url, p.author_role,
      c.name_en as category_en, c.name_fr as category_fr,
      r.video_url
    from blog_posts p
    left join blog_categories c on c.id = p.category_id
    left join lateral (
      select video_url from reels
      where blog_post_id = p.id and video_url is not null
      order by updated_at desc nulls last
      limit 1
    ) r on true
    where p.status = 'published'
    order by p.published_at desc nulls last
    limit 60`);
  return rows.map((row) => mapRow(row, false));
}

export async function postsBySlug(slug: string): Promise<BlogRow[]> {
  if (!hasDatabase() || !/^[a-z0-9-]{1,80}$/.test(slug)) return [];
  const rows = await db()`select p.id, p.slug, p.lang, p.title, p.excerpt, p.body_html, p.cover_image_url, p.published_at,
      p.seo_title, p.seo_description, p.author_name, p.author_url, p.author_role,
      c.name_en as category_en, c.name_fr as category_fr,
      r.video_url, p.service_slug
    from blog_posts p
    left join blog_categories c on c.id = p.category_id
    left join lateral (
      select video_url from reels
      where blog_post_id = p.id and video_url is not null
      order by updated_at desc nulls last
      limit 1
    ) r on true
    where p.slug = ${slug} and p.status = 'published'`;
  return rows.map((row) => mapRow(row, true));
}

export function choosePost(rows: BlogRow[], lang: "en" | "fr"): BlogRow | null {
  return rows.find((row) => row.lang === lang) ?? rows[0] ?? null;
}

// Datum wie auf den statischen Blog-Karten ("11 December 2026" /
// "11 décembre 2026"), ohne Komma, Zeitzone Europe/Berlin.
export function formatPostDate(iso: string | null, lang: "en" | "fr"): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    dateStyle: "long",
    timeZone: "Europe/Berlin",
  }).format(date);
}

