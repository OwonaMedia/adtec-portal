import postgres from "postgres";
import { nextAuthor } from "./authors";
import { applyAuthorNotice, hostsFromSite, gateArticle, gateCaption, noticeForAuthor } from "./caption-gate";
import { completeDraft, generateCoverWithRepair, generationPrompt, imagesConfigured, llmConfigured, withImageContext } from "./content-gen";
import { renderMarkdown, slugify } from "./markdown";
import { loadSocialConfig, type SocialConfig } from "./social-config";
import { publishPost } from "./social-adapters";
import { isSocialLang, PLATFORMS, type SocialLang } from "./social-env";
import { attachReels } from "./reels-service";
import {
  buildProviders as buildHashtagProviders,
  deriveTopicTerms,
  enrichCaption,
  extractCoreTags,
  HashtagFileCache,
  type HashtagInfo,
} from "./hashtag-lookup";
import { refreshSiteTopics } from "./topic-refresh";
import { TOPIC_ATTEMPT_LIMIT } from "./topic-source";
import { logJobError, redactSecrets } from "./job-log";
import { upcomingSlots } from "./slots";
import { db } from "./db";
import { loadTenant, tenantIdFrom } from "./tenant";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_IMAGE = "Daylight construction still, no text, no logos";

export function hasDatabase(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean((env.DATABASE_URL ?? "").trim());
}

function asJson(sql: postgres.Sql | postgres.TransactionSql, value: unknown) {
  return sql.json(value as postgres.JSONValue);
}

function safeImagePrompt(prompt: string, context: string): string {
  const base = /\b(?:price|prices|prix|cure|heal|healing|medical|\$|€)\b/i.test(prompt) ? SAFE_IMAGE : prompt;
  return withImageContext(base, context);
}

async function syncAccounts(sql: postgres.Sql | postgres.TransactionSql, cfg: SocialConfig) {
  for (const platform of PLATFORMS) {
    const enabled = cfg.enabledPlatforms.includes(platform);
    await sql`insert into social_accounts (platform, handle, enabled)
      values (${platform}, ${cfg.platforms[platform].handle}, ${enabled})
      on conflict (platform) do update set handle = excluded.handle, enabled = excluded.enabled`;
  }
}

async function freshSlug(sql: postgres.Sql | postgres.TransactionSql, title: string): Promise<string> {
  const base = slugify(title);
  let slug = base;
  for (let n = 2; n < 40; n += 1) {
    const taken = await sql`select 1 from blog_posts where slug = ${slug} limit 1`;
    if (!taken.length) return slug;
    slug = `${base}-${n}`.slice(0, 80);
  }
  return `${base}-${Date.now().toString(36)}`.slice(0, 80);
}

export async function runBlogJob(env: NodeJS.ProcessEnv = process.env): Promise<Record<string, unknown>> {
  const tenantId = tenantIdFrom(env);
  const cfg = loadSocialConfig(tenantId);
  if (!hasDatabase(env)) return { ok: true, generated: 0, llm: llmConfigured(env) ? "no_database" : "not_configured" };
  let listed = { inserted: 0, stale: 0, llm: "fresh" };
  try {
    listed = await refreshSiteTopics(env);
  } catch (error) {
    logJobError("topic refresh failed", error);
  }
  if (!llmConfigured(env)) return { ok: true, generated: 0, llm: "not_configured", topics: listed.inserted, stale: listed.stale };
  const brand = loadTenant(tenantId);
  const sql = db();
  await syncAccounts(sql, cfg);
  const topics = await sql`select id, title, brief, category_slug from content_topics
    where status = 'open'
       or (status = 'error' and attempts < ${TOPIC_ATTEMPT_LIMIT} and note in ('format', 'generation failed'))
    order by case
      when status = 'open' and source = 'manual' then 0
      when status = 'open' then 1
      else 2
    end, created_at asc
    limit 1`;
  if (!topics.length) return { ok: true, generated: 0, llm: "ready" };
  const topic = topics[0];
  const categoryHint = cfg.categories.some((category) => category.slug === topic.category_slug) ? String(topic.category_slug) : "";
  try {
    const prompt = generationPrompt(String(topic.title), String(topic.brief ?? ""), cfg, brand.siteUrl, brand.legalName);
    const result = await completeDraft(prompt, cfg, env, fetch, brand.legalName);
    const draft = result.draft;
    if (!draft) {
      console.error(redactSecrets(`blog draft invalid: ${result.reason ?? "format"}`));
      await sql`update content_topics set status = 'error', note = 'format', attempts = attempts + 1 where id = ${topic.id}`;
      return { ok: true, generated: 0, llm: "invalid" };
    }
    if (categoryHint) draft.categorySlug = categoryHint;
    // Bild-Station mit Cover-Reparatur (Repair Stufe 1): ein fehlgeschlagener
    // Erst-Durchlauf bekommt genau einen Zweitversuch vor der Transaktion;
    // der Erfolg wird unten als images:"repaired" sichtbar. C3-Andockung:
    // Der Lauf übergibt Mandant + Topic als Repair-Kontext; konsultiert
    // wird nur bei REPAIR_CONSULT_MODE=shadow/enforce (Default off).
    const coverResult = imagesConfigured(env)
      ? await generateCoverWithRepair(safeImagePrompt(draft.imagePrompt, cfg.imageContext), env, fetch, { tenantId, jobId: String(topic.id) })
      : { image: null, repaired: false, passes: 0 };
    const image = coverResult.image;
    // Live-Hashtag-Lookup je Plattform/Sprache VOR der Transaktion (keine
    // Netz-Aufrufe in der DB-Transaktion). Suchbegriffe aus dem echten
    // Inhalt: Blog-Titel der Sprache + Themen-Titel/-Brief + Kategorie.
    // Der Lookup wirft nie; ohne Treffer bleibt die Draft-Caption
    // unveraendert (source="static" + reason im Vermerk). Die Herkunft
    // wird je Post in social_posts.hashtag_meta gespeichert (Migration
    // 0031) - auch im Test-Modus, weil die Posts dann nur "queued" sind
    // und ihre Tags vor jedem Posting belegt vorliegen.
    const hashtagProviders = buildHashtagProviders(env, fetch);
    const hashtagCache = new HashtagFileCache(HashtagFileCache.defaultPath(env));
    const hashtagNow = new Date();
    const enrichedCaptions = {} as Record<string, Record<string, string>>;
    const hashtagMeta = {} as Record<string, HashtagInfo>;
    const hashtagSources: Record<string, number> = {};
    const enabledPlatforms = PLATFORMS.filter((platform) => cfg.enabledPlatforms.includes(platform));
    for (const platform of enabledPlatforms) {
      enrichedCaptions[platform] = {};
      for (const lang of cfg.languages) {
        const rawCaption = draft.captions[platform][lang];
        const terms = deriveTopicTerms(draft.blog[lang].title, [topic.title, topic.brief ?? "", draft.categorySlug]);
        const enriched = await enrichCaption(rawCaption, platform, terms, extractCoreTags(rawCaption), {
          providers: hashtagProviders, cache: hashtagCache, now: hashtagNow, lang,
        });
        enrichedCaptions[platform][lang] = enriched.caption;
        hashtagMeta[`${platform}:${lang}`] = enriched.info;
        hashtagSources[enriched.info.source] = (hashtagSources[enriched.info.source] ?? 0) + 1;
      }
    }
    await sql.begin(async (tx) => {
      let cover: string | null = null;
      if (image) {
        const stored = await tx`insert into media_assets (content_type, bytes) values (${image.contentType}, ${Buffer.from(image.bytes)}) returning id`;
        cover = `${brand.siteUrl}/media/${stored[0].id}`;
      }
      const category = cfg.categories.find((item) => item.slug === draft.categorySlug) ?? cfg.categories[0];
      const savedCategory = await tx`insert into blog_categories (slug, name_en, name_fr)
        values (${category.slug}, ${category.en}, ${category.fr})
        on conflict (slug) do update set name_en = excluded.name_en, name_fr = excluded.name_fr
        returning id`;
      const slug = await freshSlug(tx, draft.blog.en.title);
      const lastBlog = await tx`select author_name from blog_posts order by created_at desc limit 1`;
      const blogAuthor = nextAuthor(cfg.authors, (lastBlog[0]?.author_name as string | undefined) ?? null);
      const blogIds: Partial<Record<SocialLang, string>> = {};
      const publishedReels: {
        id: string; lang: SocialLang; title: string; slug: string; excerpt: string; bodyText?: string;
        authorName: string; authorUrl: string | null; authorRole: string | null;
      }[] = [];
      const hosts = hostsFromSite(brand.siteUrl);
      for (const lang of cfg.languages) {
        const post = draft.blog[lang];
        const notice = noticeForAuthor(cfg.aiNotice[lang], blogAuthor.name);
        const bodyMd = applyAuthorNotice(post.bodyMd, cfg.aiNotice[lang], blogAuthor.name);
        const gate = gateArticle({
          lang, text: `${post.title}\n${bodyMd}`, aiNotice: notice,
          bannedWords: cfg.bannedWords, linkPolicy: cfg.linkPolicy, ownHosts: hosts,
        });
        const status = gate.ok ? "published" : "draft";
        const inserted = await tx`insert into blog_posts (
          slug, lang, title, excerpt, body_md, body_html, cover_image_url, category_id, status, published_at,
          seo_title, seo_description, ai_generated, gate_result, author_name, author_url, author_role, topic_id
        ) values (
          ${slug}, ${lang}, ${post.title}, ${post.excerpt}, ${bodyMd}, ${renderMarkdown(bodyMd)}, ${cover}, ${savedCategory[0].id},
          ${status}, case when ${status} = 'published' then now() else null end,
          ${post.seoTitle}, ${post.seoDescription}, true, ${asJson(tx, gate)},
          ${blogAuthor.name}, ${blogAuthor.url}, ${blogAuthor.role}, ${topic.id}
        ) returning id`;
        blogIds[lang] = inserted[0].id as string;
        if (gate.ok) {
          publishedReels.push({
            id: inserted[0].id as string,
            lang,
            title: post.title,
            slug,
            excerpt: post.excerpt,
            bodyText: bodyMd,
            authorName: blogAuthor.name,
            authorUrl: blogAuthor.url,
            authorRole: blogAuthor.role,
          });
        }
      }
      const lastSocial = await tx`select author_name from social_posts order by created_at desc limit 1`;
      let lastName = (lastSocial[0]?.author_name as string | undefined) ?? null;
      const platforms = enabledPlatforms;
      const slots = upcomingSlots(new Date(), cfg.postingSlots, cfg.timezone, platforms.length * cfg.languages.length);
      let slotIndex = 0;
      for (const platform of platforms) {
        for (const lang of cfg.languages) {
          const author = nextAuthor(cfg.authors, lastName);
          lastName = author.name;
          const caption = applyAuthorNotice(enrichedCaptions[platform][lang], cfg.aiNotice[lang], author.name);
          const media = platform === "facebook" || platform === "instagram" || platform === "pinterest" ? cover : null;
          await tx`insert into social_posts (
            platform, lang, caption, media_url, status, scheduled_at, author_name, author_url, author_role, blog_post_id, topic_id, hashtag_meta
          ) values (
            ${platform}, ${lang}, ${caption}, ${media}, 'queued', ${slots[slotIndex]},
            ${author.name}, ${author.url}, ${author.role}, ${blogIds[lang] ?? null}, ${topic.id},
            ${asJson(tx, hashtagMeta[`${platform}:${lang}`])}
          )`;
          slotIndex += 1;
        }
      }
      await attachReels(tx, env, publishedReels);
      await tx`update content_topics set status = 'generated', note = null where id = ${topic.id}`;
    });
    return {
      ok: true, generated: 1, llm: "ready",
      images: image ? (coverResult.repaired ? "repaired" : "stored") : imagesConfigured(env) ? "failed" : "not_configured",
      hashtags: hashtagSources,
      // C3-Beleg des Laufs (nur bei shadow/enforce gesetzt): Refs ins
      // Repair-Gedächtnis dieses Mandanten + Eskalations-Markierung.
      ...(coverResult.consultMode
        ? {
            coverRepair: {
              mode: coverResult.consultMode,
              consultationRef: coverResult.consultationRef ?? "",
              memoryRef: coverResult.memoryRef ?? "",
              escalated: Boolean(coverResult.escalated),
            },
          }
        : {}),
    };
  } catch (error) {
    logJobError("blog job failed", error);
    try {
      await sql`update content_topics set status = 'error', note = 'generation failed', attempts = attempts + 1
        where id = ${topic.id} and status in ('open', 'error')`;
    } catch {
      // Der Job meldet den Fehlschlag ohne den Rohtext.
    }
    return { ok: true, generated: 0, llm: "error" };
  }
}

export async function runSocialJob(env: NodeJS.ProcessEnv = process.env): Promise<Record<string, unknown>> {
  const tenantId = tenantIdFrom(env);
  const cfg = loadSocialConfig(tenantId);
  if (!hasDatabase(env)) return { ok: true, gated: 0, published: 0, database: "missing" };
  const brand = loadTenant(tenantId);
  const sql = db();
  await syncAccounts(sql, cfg);
  const hosts = hostsFromSite(brand.siteUrl);
  const queued = await sql`select id, platform, lang, caption, author_name from social_posts where status = 'queued' order by created_at asc limit 40`;
  let gated = 0;
  let rejected = 0;
  for (const post of queued) {
    const lang = String(post.lang);
    const notice = isSocialLang(lang) ? noticeForAuthor(cfg.aiNotice[lang], String(post.author_name ?? "")) : "";
    const recent = await sql`select caption from social_posts
      where platform = ${post.platform} and lang = ${post.lang} and id <> ${post.id}
        and status in ('queued', 'gated', 'published')
      order by created_at desc limit 40`;
    const result = gateCaption({
      platform: String(post.platform),
      lang,
      caption: String(post.caption),
      aiNotice: notice,
      bannedWords: cfg.bannedWords,
      linkPolicy: cfg.linkPolicy,
      ownHosts: hosts,
      recentCaptions: recent.map((row) => String(row.caption)),
    });
    if (!result.ok) {
      await sql`update social_posts set status = 'rejected', gate_result = ${asJson(sql, result)}, updated_at = now()
        where id = ${post.id} and status = 'queued'`;
      rejected += 1;
    } else {
      await sql`update social_posts set status = 'gated', gate_result = ${asJson(sql, { ok: true })}, updated_at = now()
        where id = ${post.id} and status = 'queued'`;
      gated += 1;
    }
  }
  const due = await sql`select s.id, s.platform, s.lang, s.caption, s.media_url, b.slug as blog_slug
    from social_posts s
    left join blog_posts b on b.id = s.blog_post_id
    where s.status = 'gated' and (s.scheduled_at is null or s.scheduled_at <= now())
    order by s.scheduled_at asc nulls first limit 8`;
  const counts = { published: 0, failed: 0, blocked: 0, testMode: 0, notConfigured: 0, disabled: 0 };
  for (const post of due) {
    const destination = cfg.linkPolicy === "none" || !post.blog_slug
      ? null
      : `${brand.siteUrl}/blog/${post.blog_slug}?lang=${post.lang}`;
    const result = await publishPost(String(post.platform), {
      caption: String(post.caption),
      mediaUrl: post.media_url ? String(post.media_url) : null,
      link: destination,
    }, env);
    if (result.status === "published") {
      await sql`update social_posts set status = 'published', external_id = ${result.externalId}, published_at = now(), error = null, updated_at = now()
        where id = ${post.id} and status = 'gated'`;
      counts.published += 1;
    } else if (result.status === "failed") {
      await sql`update social_posts set status = 'failed', error = ${result.error}, updated_at = now()
        where id = ${post.id} and status = 'gated'`;
      counts.failed += 1;
    } else if (result.status === "blocked") {
      // Einzelbild-Sperre (Firmin 29.12.2026): Der Post bestünde nur aus
      // einem Bild (FB-Foto, IG-Bild, Pinterest-Pin) – blockiert statt
      // gepostet, mit sichtbarem Stopp-Grund in der Zeile. Kein Retry:
      // 'blocked' ist ein Endzustand wie 'rejected'.
      await sql`update social_posts set status = 'blocked', error = ${result.error}, updated_at = now()
        where id = ${post.id} and status = 'gated'`;
      counts.blocked += 1;
    } else if (result.status === "test_mode") counts.testMode += 1;
    else if (result.status === "not_configured") counts.notConfigured += 1;
    else counts.disabled += 1;
  }
  return { ok: true, gated, rejected, ...counts };
}

export async function addTopic(input: { title: string; brief: string; category: string }): Promise<string> {
  const cfg = loadSocialConfig(tenantIdFrom());
  const title = input.title.trim();
  const brief = input.brief.trim();
  if (title.length < 8 || title.length > 160) return "title";
  if (brief.length > 500) return "brief";
  if (!cfg.categories.some((category) => category.slug === input.category)) return "category";
  await db()`insert into content_topics (title, brief, category_slug, source) values (${title}, ${brief || null}, ${input.category}, 'manual')`;
  return "saved";
}

export async function reopenTopic(id: string): Promise<string> {
  if (!UUID.test(id)) return "id";
  const rows = await db()`update content_topics set status = 'open', note = null where id = ${id} and status = 'error' returning id`;
  return rows.length ? "saved" : "state";
}

export async function blockSocialPost(id: string): Promise<string> {
  if (!UUID.test(id)) return "id";
  const gate = { ok: false, reasons: ["blocked"] };
  const rows = await db()`update social_posts
    set status = 'blocked', gate_result = ${asJson(db(), gate)}, error = null, updated_at = now()
    where id = ${id} and status in ('queued', 'gated', 'failed', 'rejected')
    returning id`;
  return rows.length ? "blocked" : "state";
}

export async function retrySocialPost(id: string, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  if (!UUID.test(id)) return "id";
  const cfg = loadSocialConfig(tenantIdFrom(env));
  const brand = loadTenant(tenantIdFrom(env));
  const rows = await db()`select id, platform, lang, caption, status, author_name from social_posts where id = ${id}`;
  if (!rows.length) return "missing";
  if (rows[0].status === "published") return "published";
  const lang = String(rows[0].lang);
  const recent = await db()`select caption from social_posts
    where platform = ${rows[0].platform} and lang = ${rows[0].lang} and id <> ${id}
      and status in ('queued', 'gated', 'published')
    order by created_at desc limit 40`;
  const result = gateCaption({
    platform: String(rows[0].platform),
    lang,
    caption: String(rows[0].caption),
    aiNotice: isSocialLang(lang) ? noticeForAuthor(cfg.aiNotice[lang], String(rows[0].author_name ?? "")) : "",
    bannedWords: cfg.bannedWords,
    linkPolicy: cfg.linkPolicy,
    ownHosts: hostsFromSite(brand.siteUrl),
    recentCaptions: recent.map((row) => String(row.caption)),
  });
  if (!result.ok) {
    await db()`update social_posts set status = 'rejected', gate_result = ${asJson(db(), result)}, updated_at = now() where id = ${id}`;
    return "rejected";
  }
  await db()`update social_posts set status = 'gated', gate_result = ${asJson(db(), { ok: true })}, error = null, updated_at = now() where id = ${id}`;
  return "gated";
}

export async function unpublishBlog(id: string): Promise<string> {
  if (!UUID.test(id)) return "id";
  const rows = await db()`update blog_posts set status = 'draft', updated_at = now() where id = ${id} and status = 'published' returning id`;
  return rows.length ? "draft" : "state";
}

export async function republishBlog(id: string, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  if (!UUID.test(id)) return "id";
  const cfg = loadSocialConfig(tenantIdFrom(env));
  const brand = loadTenant(tenantIdFrom(env));
  const rows = await db()`select id, lang, title, slug, excerpt, body_md, status, author_name, author_url, author_role from blog_posts where id = ${id}`;
  if (!rows.length) return "missing";
  const lang = String(rows[0].lang);
  const authorName = String(rows[0].author_name ?? "");
  const template = isSocialLang(lang) ? cfg.aiNotice[lang] : "";
  const notice = noticeForAuthor(template, authorName);
  const body = applyAuthorNotice(String(rows[0].body_md), template, authorName);
  const gate = gateArticle({
    lang,
    text: `${rows[0].title}\n${body}`,
    aiNotice: notice,
    bannedWords: cfg.bannedWords,
    linkPolicy: cfg.linkPolicy,
    ownHosts: hostsFromSite(brand.siteUrl),
  });
  if (!gate.ok) {
    await db()`update blog_posts set status = 'draft', body_md = ${body}, body_html = ${renderMarkdown(body)}, gate_result = ${asJson(db(), gate)}, updated_at = now() where id = ${id}`;
    return "rejected";
  }
  await db()`update blog_posts set status = 'published', published_at = coalesce(published_at, now()), body_md = ${body}, body_html = ${renderMarkdown(body)},
    gate_result = ${asJson(db(), gate)}, updated_at = now() where id = ${id}`;
  if (lang === "en" || lang === "fr") {
    await attachReels(db(), env, [{
      id,
      lang,
      title: String(rows[0].title),
      slug: String(rows[0].slug),
      excerpt: String(rows[0].excerpt ?? ""),
      bodyText: String(rows[0].body_md ?? ""),
      authorName: String(rows[0].author_name),
      authorUrl: (rows[0].author_url as string | null) ?? null,
      authorRole: (rows[0].author_role as string | null) ?? null,
    }]);
  }
  return "published";
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}
