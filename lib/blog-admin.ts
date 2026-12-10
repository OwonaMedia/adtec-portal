// Blog-CMS für den Owner unter /site/blog: neuen Beitrag anlegen, veröffentlichen,
// archivieren und wiederherstellen. Manuelle Beiträge gehen nicht durch das
// Gate der automatischen Beiträge (kein KI-Hinweis, keine Social-Texte);
// der Owner verantwortet seine eigenen Worte.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DRAFT_LIMITS } from "./content-gen";
import { db } from "./db";
import { renderMarkdown, slugify } from "./markdown";
import { decodeEntities, escapeHtml } from "./site-content-core";
import { translateText, type SiteLang } from "./site-translate";
import { loadSocialConfig } from "./social-config";
import { tenantIdFrom } from "./tenant";
import type { FetchLike } from "./social-adapters";

export type BlogService = {
  slug: string;
  nameEn: string;
  nameFr: string;
  descEn: string;
  descFr: string;
};

// Die Leistungen stehen in der Services-Seite des Mandanten: je eine
// .service-card mit <h3 data-fr> (Englisch im Element, Französisch im Attribut)
// und der Beschreibung darunter. So gilt die Auswahl für adtec und nhy, ohne
// dass die Leistungen doppelt gepflegt werden.
const SERVICE_RE = /<article\s+class="service-card">([\s\S]*?)<\/article>/gi;
const H3_RE = /<h3\b[^>]*\bdata-fr="([^"]*)"[^>]*>([^<]*)<\/h3>/i;
const P_RE = /<p\b[^>]*\bdata-fr="([^"]*)"[^>]*>([^<]*)<\/p>/i;

export function listServices(html: string): BlogService[] {
  const out: BlogService[] = [];
  for (const block of html.matchAll(SERVICE_RE)) {
    const h = H3_RE.exec(block[1]);
    if (!h) continue;
    const p = P_RE.exec(block[1]);
    const nameEn = decodeEntities(h[2]).trim();
    const nameFr = decodeEntities(h[1]).trim();
    const slug = slugify(nameEn);
    if (!slug || out.some((s) => s.slug === slug)) continue;
    out.push({
      slug,
      nameEn,
      nameFr,
      descEn: p ? decodeEntities(p[2]).trim() : "",
      descFr: p ? decodeEntities(p[1]).trim() : "",
    });
  }
  return out;
}

export function servicesOf(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): BlogService[] {
  try {
    const html = readFileSync(join(cwd, "tenants", tenantIdFrom(env), "public", "services.html"), "utf8");
    return listServices(html);
  } catch {
    return [];
  }
}

export function serviceBySlug(services: BlogService[], slug: string | null): BlogService | null {
  if (!slug) return null;
  return services.find((s) => s.slug === slug) ?? null;
}

// Karte mit dem passenden Angebot. Nutzt .card aus globals.css, damit der
// gewählte Website-Stil (Farben über --card/--line/--accent) auch hier greift.
export function serviceCardHtml(service: BlogService, lang: SiteLang): string {
  const name = lang === "fr" ? service.nameFr : service.nameEn;
  const desc = lang === "fr" ? service.descFr : service.descEn;
  const cta = lang === "fr" ? "Voir nos services" : "See our services";
  return `<div class="card service-embed"><h3>${escapeHtml(name)}</h3>`
    + (desc ? `<p>${escapeHtml(desc)}</p>` : "")
    + `<p><a href="/services.html">${escapeHtml(cta)}</a></p></div>`;
}

// Karte nach der Hälfte der Absätze, wie ein eingebettetes Angebot zwischen
// den Textblöcken. Ohne gewählte Leistung bleibt der Text unverändert.
export function insertServiceCard(bodyHtml: string, service: BlogService | null, lang: SiteLang): string {
  if (!service) return bodyHtml;
  const closes: number[] = [];
  const re = /<\/p>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bodyHtml)) !== null) closes.push(m.index + m[0].length);
  if (closes.length === 0) return bodyHtml + serviceCardHtml(service, lang);
  const at = closes[Math.max(0, Math.ceil(closes.length / 2) - 1)];
  return bodyHtml.slice(0, at) + serviceCardHtml(service, lang) + bodyHtml.slice(at);
}

// Textprüfung für den Beitragstext: Zeilenumbrüche bleiben (Markdown),
// anders als checkText in site-content-core, das alles in eine Zeile faltet.
export function checkBody(raw: string, max = DRAFT_LIMITS.bodyMd): { ok: true; value: string } | { ok: false; code: string } {
  const value = raw.replace(/\r\n?/g, "\n").trim();
  if (!value) return { ok: false, code: "empty" };
  if (value.length > max) return { ok: false, code: "long" };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return { ok: false, code: "chars" };
  return { ok: true, value };
}

// Kurzbeschreibung aus dem ersten Absatz, wenn der Owner keine schreibt.
// Eine Überschrift am Anfang wird übersprungen.
export function excerptFromBody(bodyMd: string, max = DRAFT_LIMITS.excerpt): string {
  const paragraphs = bodyMd.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const first = paragraphs.find((p) => !/^#{1,3}\s/.test(p)) ?? paragraphs[0] ?? "";
  const plain = first
    .replace(/^#{1,3}\s+/, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= max) return plain;
  const head = plain.slice(0, max);
  const space = head.lastIndexOf(" ");
  return (space > 40 ? head.slice(0, space) : head).trimEnd();
}

// Übersetzt den Beitragstext zeilenweise, damit Überschriften und Listen
// ihre Markdown-Zeichen behalten. Eine Zeile, die sich nicht übersetzen
// lässt, bleibt in der Ausgangssprache; translated sagt das.
export async function translateBody(
  bodyMd: string,
  from: SiteLang,
  to: SiteLang,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: FetchLike,
): Promise<{ body: string; translated: boolean }> {
  const lines = bodyMd.split("\n");
  let okAll = true;
  const out: string[] = [];
  for (const line of lines) {
    const m = /^(#{1,3}\s+|[-*]\s+|\d+[.)]\s+|>\s+)?(.*)$/.exec(line);
    const prefix = m?.[1] ?? "";
    const text = (m?.[2] ?? "").trim();
    if (!text || text.length > 2000) {
      if (text) okAll = false;
      out.push(line);
      continue;
    }
    const translated = await translateText(text, from, to, env, fetchImpl);
    if (!translated) {
      okAll = false;
      out.push(line);
      continue;
    }
    out.push(prefix + translated);
  }
  return { body: out.join("\n"), translated: okAll };
}

export type BlogPostInput = {
  titleEn: string;
  titleFr: string;
  excerptEn: string;
  excerptFr: string;
  bodyEn: string;
  bodyFr: string;
  categorySlug: string;
  serviceSlug: string | null;
  coverImageUrl: string | null;
  authorName: string;
  status: "draft" | "published";
};

async function freshBlogSlug(sql: ReturnType<typeof db>, title: string): Promise<string> {
  const base = slugify(title);
  let slug = base;
  for (let n = 2; n < 40; n += 1) {
    const taken = await sql`select 1 from blog_posts where slug = ${slug} limit 1`;
    if (!taken.length) return slug;
    slug = `${base}-${n}`.slice(0, 80);
  }
  return `${base}-${Date.now().toString(36)}`.slice(0, 80);
}

async function categoryId(sql: ReturnType<typeof db>, slug: string): Promise<string> {
  const cfg = loadSocialConfig(tenantIdFrom());
  const category = cfg.categories.find((c) => c.slug === slug) ?? cfg.categories[0];
  const saved = await sql`insert into blog_categories (slug, name_en, name_fr)
    values (${category.slug}, ${category.en}, ${category.fr})
    on conflict (slug) do update set name_en = excluded.name_en, name_fr = excluded.name_fr
    returning id`;
  return String(saved[0].id);
}

function seoTitle(title: string): string {
  return title.slice(0, DRAFT_LIMITS.seoTitle);
}

function seoDescription(excerpt: string, title: string): string {
  return (excerpt || title).slice(0, DRAFT_LIMITS.seoDescription);
}

export async function createBlogPost(input: BlogPostInput): Promise<{ ok: true; slug: string } | { ok: false; code: string }> {
  const sql = db();
  const slug = await freshBlogSlug(sql, input.titleEn);
  const catId = await categoryId(sql, input.categorySlug);
  try {
    await sql.begin(async (tx) => {
      for (const lang of ["en", "fr"] as const) {
        const title = lang === "en" ? input.titleEn : input.titleFr;
        const excerpt = lang === "en" ? input.excerptEn : input.excerptFr;
        const bodyMd = lang === "en" ? input.bodyEn : input.bodyFr;
        await tx`insert into blog_posts (
            slug, lang, title, excerpt, body_md, body_html, cover_image_url, category_id, status, published_at,
            seo_title, seo_description, ai_generated, gate_result, author_name, author_url, author_role, topic_id, service_slug
          ) values (
            ${slug}, ${lang}, ${title}, ${excerpt}, ${bodyMd}, ${renderMarkdown(bodyMd)}, ${input.coverImageUrl}, ${catId},
            ${input.status}, case when ${input.status} = 'published' then now() else null end,
            ${seoTitle(title)}, ${seoDescription(excerpt, title)}, false, null, ${input.authorName}, null, null, null, ${input.serviceSlug}
          )`;
      }
    });
  } catch {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, slug };
}

export async function updateBlogPost(
  slug: string,
  input: BlogPostInput,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const sql = db();
  const catId = await categoryId(sql, input.categorySlug);
  const existing = await sql`select lang from blog_posts where slug = ${slug}`;
  if (!existing.length) return { ok: false, code: "unknown" };
  try {
    await sql.begin(async (tx) => {
      for (const lang of ["en", "fr"] as const) {
        const title = lang === "en" ? input.titleEn : input.titleFr;
        const excerpt = lang === "en" ? input.excerptEn : input.excerptFr;
        const bodyMd = lang === "en" ? input.bodyEn : input.bodyFr;
        await tx`insert into blog_posts (
            slug, lang, title, excerpt, body_md, body_html, cover_image_url, category_id, status, published_at,
            seo_title, seo_description, ai_generated, gate_result, author_name, author_url, author_role, topic_id, service_slug
          ) values (
            ${slug}, ${lang}, ${title}, ${excerpt}, ${bodyMd}, ${renderMarkdown(bodyMd)}, ${input.coverImageUrl}, ${catId},
            ${input.status}, case when ${input.status} = 'published' then now() else null end,
            ${seoTitle(title)}, ${seoDescription(excerpt, title)}, false, null, ${input.authorName}, null, null, null, ${input.serviceSlug}
          )
          on conflict (slug, lang) do update set
            title = excluded.title, excerpt = excluded.excerpt,
            body_md = excluded.body_md, body_html = excluded.body_html,
            cover_image_url = excluded.cover_image_url, category_id = excluded.category_id,
            status = excluded.status,
            published_at = case when excluded.status = 'published' then coalesce(blog_posts.published_at, now()) else blog_posts.published_at end,
            seo_title = excluded.seo_title, seo_description = excluded.seo_description,
            service_slug = excluded.service_slug, updated_at = now()`;
      }
    });
  } catch {
    return { ok: false, code: "unknown" };
  }
  return { ok: true };
}

// Statuswechsel für beide Sprachzeilen eines Beitrags zugleich.
// Archivieren ist kein Löschen: Der Beitrag verschwindet nur aus dem Blog.
export async function setBlogStatus(slug: string, status: "draft" | "published" | "archived"): Promise<number> {
  const rows = await db()`update blog_posts set status = ${status},
      published_at = case when ${status} = 'published' then coalesce(published_at, now()) else published_at end,
      updated_at = now()
    where slug = ${slug} and status <> ${status} returning id`;
  return rows.length;
}

export type AdminBlogRow = {
  slug: string;
  lang: string;
  title: string;
  status: string;
  authorName: string;
  publishedAt: string | null;
  createdAt: string;
};

export async function listBlogAdmin(): Promise<AdminBlogRow[]> {
  const rows = await db()`select slug, lang, title, status, author_name, published_at, created_at
    from blog_posts order by created_at desc limit 100`;
  return rows.map((r) => ({
    slug: String(r.slug),
    lang: String(r.lang),
    title: String(r.title),
    status: String(r.status),
    authorName: String(r.author_name),
    publishedAt: r.published_at ? new Date(String(r.published_at)).toISOString() : null,
    createdAt: new Date(String(r.created_at)).toISOString(),
  }));
}

export type AdminBlogDetail = AdminBlogRow & {
  excerpt: string;
  bodyMd: string;
  coverImageUrl: string | null;
  categorySlug: string | null;
  serviceSlug: string | null;
};

export async function blogPostBySlug(slug: string): Promise<AdminBlogDetail[]> {
  const rows = await db()`select p.slug, p.lang, p.title, p.status, p.author_name, p.published_at, p.created_at,
      p.excerpt, p.body_md, p.cover_image_url, p.service_slug, c.slug as category_slug
    from blog_posts p left join blog_categories c on c.id = p.category_id
    where p.slug = ${slug} order by p.lang`;
  return rows.map((r) => ({
    slug: String(r.slug),
    lang: String(r.lang),
    title: String(r.title),
    status: String(r.status),
    authorName: String(r.author_name),
    publishedAt: r.published_at ? new Date(String(r.published_at)).toISOString() : null,
    createdAt: new Date(String(r.created_at)).toISOString(),
    excerpt: r.excerpt ? String(r.excerpt) : "",
    bodyMd: String(r.body_md ?? ""),
    coverImageUrl: r.cover_image_url ? String(r.cover_image_url) : null,
    categorySlug: r.category_slug ? String(r.category_slug) : null,
    serviceSlug: r.service_slug ? String(r.service_slug) : null,
  }));
}
