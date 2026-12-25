import postgres from "postgres";
import { hostsFromSite } from "./caption-gate";
import { db } from "./db";
import { REEL_LEASE_MS, selectClaimPick, type ClaimRow } from "./reels-claim";
import { loadReelsConfig, type ReelsConfig } from "./reels-config";
import { reelsEnabled, reelsMode } from "./reels-env";
import { gateReelCaption, isReelPlatform } from "./reels-gate";
import { composeReel } from "./reels-plan";
import { applyReelResult, claimIsStale, readReelResult } from "./reels-result";
import { voiceMode } from "./reels-voice";
import { nextSlot } from "./slots";
import { loadSocialConfig } from "./social-config";
import { loadTenant, tenantIdFrom } from "./tenant";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Sql = postgres.Sql | postgres.TransactionSql;

export type ReelSource = {
  id: string;
  lang: string;
  title: string;
  slug: string;
  excerpt?: string;
  bodyText?: string;
  authorName: string;
  authorUrl: string | null;
  authorRole: string | null;
};

function hasDatabase(env: NodeJS.ProcessEnv): boolean {
  return Boolean((env.DATABASE_URL ?? "").trim());
}

// Nur bekannte Plattformen und ID-förmige Werte verlassen das Portal –
// dieselbe Reinigung wie beim Ergebnis (reels-result).
function cleanExternalIds(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isReelPlatform(key)) continue;
    if (typeof value !== "string" || !/^[A-Za-z0-9._:-]{1,120}$/.test(value)) continue;
    out[key] = value;
  }
  return out;
}

function ms(value: unknown): number | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  const time = date.getTime();
  return Number.isNaN(time) ? null : time;
}

// Der Hinweis nennt nur die generische KI-Stimme: Der Klon-Modus ist entfernt
// (11.12.2026). Den genauen Stimmen-Nachweis (Kokoro/Piper + Lizenz) hängt der
// Worker zur Laufzeit an die Captions an, wenn die Stimme wirklich gesprochen hat.
function noticeFor(cfg: ReelsConfig, lang: "en" | "fr"): string {
  return cfg.notices[lang].generic;
}

export async function attachReels(sql: Sql, env: NodeJS.ProcessEnv, posts: ReelSource[], now = new Date()): Promise<number> {
  if (!reelsEnabled(env)) return 0;
  const tenantId = tenantIdFrom(env);
  const cfg = loadReelsConfig(tenantId);
  if (!cfg.enabled) return 0;
  const social = loadSocialConfig(tenantId);
  const brand = loadTenant(tenantId);
  const ready = posts.filter((post) => post.lang === "en" || post.lang === "fr");
  if (!ready.length) return 0;
  const last = await sql`select max(scheduled_at) as at from reels`;
  let cursor = now;
  const lastAt = ms(last[0]?.at);
  if (lastAt) {
    const earliest = lastAt + cfg.cooldownHours * 60 * 60 * 1000;
    if (earliest > cursor.getTime()) cursor = new Date(earliest - 1000);
  }
  let count = 0;
  for (const post of ready) {
    const existing = await sql`select id from reels where blog_post_id = ${post.id} limit 1`;
    if (existing.length) continue;
    const lang = post.lang === "fr" ? "fr" : "en";
    const composed = composeReel({
      lang,
      title: post.title,
      slug: post.slug,
      siteUrl: brand.siteUrl,
      authorName: post.authorName,
      authorUrl: post.authorUrl,
      authorRole: post.authorRole,
      brandClose: cfg.brandClose[lang],
      linkPhrase: cfg.linkPhrase[lang],
      hashtags: cfg.hashtags,
      shortsTag: cfg.shortsTag,
      platforms: cfg.enabledPlatforms,
      bannedWords: social.bannedWords,
      overlays: cfg.overlays[lang],
      stockQueries: cfg.stockQueries,
      sceneCount: cfg.sceneCount,
      maxAiStills: cfg.maxAiStills,
      durationMin: cfg.durationMin,
      durationMax: cfg.durationMax,
      cta: cfg.cta[lang],
      notices: cfg.notices[lang],
      articleText: post.excerpt ?? "",
      bodyText: post.bodyText ?? "",
      imageContext: social.imageContext,
    });
    const slot = composed.status === "planned" ? nextSlot(cursor, cfg.postingSlots, cfg.timezone) : null;
    await sql`insert into reels (
      blog_post_id, lang, author_name, author_url, author_role, voice_mode, script, scene_plan, captions,
      gate_result, status, scheduled_at
    ) values (
      ${post.id}, ${lang}, ${composed.authorName}, ${composed.authorUrl}, ${composed.authorRole}, ${composed.voiceMode},
      ${composed.script}, ${sql.json(composed.scenes as postgres.JSONValue)}, ${sql.json(composed.captions as postgres.JSONValue)},
      ${sql.json(composed.gate as postgres.JSONValue)}, ${composed.status}, ${slot}
    )`;
    if (slot) cursor = new Date(slot.getTime() + cfg.cooldownHours * 60 * 60 * 1000 - 1000);
    count += 1;
  }
  return count;
}

export async function claimNextReel(env: NodeJS.ProcessEnv = process.env, now = new Date()) {
  const mode = reelsMode(env);
  if (mode === "disabled" || !hasDatabase(env)) return { ok: true as const, mode, reel: null };
  const tenantId = tenantIdFrom(env);
  const cfg = loadReelsConfig(tenantId);
  if (!cfg.enabled) return { ok: true as const, mode: "disabled" as const, reel: null };
  const brand = loadTenant(tenantId);
  const sql = db();
  let publishOnly = false;
  const claimed = await sql.begin(async (tx) => {
    const rows = await tx`select id, status, scheduled_at, lease_until, claimed_at, published_at, author_name, lang, voice_mode,
      video_url, cover_url, duration_s, external_ids
      from reels
      where status in ('planned', 'claimed', 'rendered', 'gated', 'published')
      order by scheduled_at asc nulls last
      for update`;
    const candidates: ClaimRow[] = rows.map((row) => ({
      id: String(row.id),
      status: String(row.status),
      scheduledAt: ms(row.scheduled_at),
      leaseUntil: ms(row.lease_until),
      claimedAt: ms(row.claimed_at),
      publishedAt: ms(row.published_at),
      hasVideo: Boolean(row.video_url),
    }));
    const pick = selectClaimPick(candidates, now.getTime(), cfg.cooldownHours * 60 * 60 * 1000);
    if (!pick) return null;
    const id = pick.id;
    publishOnly = pick.publishOnly;
    const row = rows.find((item) => String(item.id) === id);
    const lang = String(row?.lang) === "fr" ? "fr" : "en";
    // voiceMode() liefert seit 11.12.2026 immer generic_tts: Alte Zeilen mit
    // voice_mode clone_salomon werden hier abgelehnt, statt mit falschem Label zu rendern.
    const legal = voiceMode(String(row?.author_name ?? ""), lang);
    if (row && legal !== row.voice_mode) {
      await tx`update reels set voice_mode = 'generic_tts', status = 'rejected',
        gate_result = ${tx.json({ ok: false, reasons: ["voice"] })}, updated_at = now()
        where id = ${id}`;
      return null;
    }
    const lease = new Date(now.getTime() + REEL_LEASE_MS);
    const updated = await tx`update reels set
      status = 'claimed',
      claimed_at = case when status = 'claimed' and lease_until > ${now} then claimed_at else ${now} end,
      lease_until = ${lease},
      updated_at = now()
      where id = ${id}
      returning id, lang, voice_mode, script, scene_plan, captions, author_name, lease_until, claimed_at, blog_post_id,
      video_url, cover_url, duration_s, external_ids`;
    return updated[0] ?? null;
  });
  if (!claimed) return { ok: true as const, mode, reel: null };
  let blogPath: string | null = null;
  if (claimed.blog_post_id) {
    const posts = await sql`select slug from blog_posts where id = ${claimed.blog_post_id}`;
    if (posts[0]?.slug) blogPath = `/blog/${posts[0].slug}?lang=${claimed.lang}`;
  }
  const lang = claimed.lang === "fr" ? "fr" : "en";
  return {
    ok: true as const,
    mode,
    reel: {
      id: String(claimed.id),
      lang,
      voiceMode: claimed.voice_mode,
      script: String(claimed.script),
      scenes: claimed.scene_plan,
      captions: claimed.captions,
      authorName: String(claimed.author_name),
      blogPath,
      leaseUntil: new Date(claimed.lease_until as Date).toISOString(),
      claimedAt: new Date(claimed.claimed_at as Date).toISOString(),
      publishOnly,
      ...(publishOnly
        ? {
            videoUrl: claimed.video_url ? String(claimed.video_url) : null,
            coverUrl: claimed.cover_url ? String(claimed.cover_url) : null,
            durationSeconds: typeof claimed.duration_s === "number" ? claimed.duration_s : null,
            externalIds: cleanExternalIds(claimed.external_ids),
          }
        : {}),
      branding: {
        wordmark: cfg.wordmark,
        cta: cfg.cta[lang],
        siteUrl: brand.siteUrl,
        colors: {
          accent: brand.colors.accent,
          accentInk: brand.colors.accentInk,
          themeLight: brand.colors.themeLight,
          themeDark: brand.colors.themeDark,
        },
      },
    },
  };
}

export async function recordReelResult(id: string, body: unknown, env: NodeJS.ProcessEnv = process.env) {
  if (!UUID.test(id)) return { http: 400, body: { ok: false } };
  const mode = reelsMode(env);
  if (mode === "disabled" || !hasDatabase(env)) return { http: 200, body: { ok: false, mode: "disabled" } };
  const parsed = readReelResult(body);
  if (!parsed) return { http: 400, body: { ok: false } };
  const sql = db();
  const rows = await sql`select id, status, blog_post_id, claimed_at from reels where id = ${id}`;
  if (!rows.length) return { http: 404, body: { ok: false } };
  if (String(rows[0].status) === "published") return { http: 200, body: { ok: true, status: "published", mode } };
  // Claim-Epoche: Hat ein neuer Claim die Zeile nach Ablauf der alten Lease
  // uebernommen (claimed_at gewechselt), ist die Meldung des alten Workers
  // veraltet und wird abgelehnt. Ist die Epoche unveraendert, nimmt das Portal
  // die Meldung auch nach Lease-Ablauf an – ein langer Render stirbt nicht mehr
  // an der Lease, solange niemand den Job neu beansprucht hat.
  if (parsed.claimedAt && claimIsStale(ms(rows[0].claimed_at), parsed.claimedAt)) {
    return { http: 409, body: { ok: false, code: "stale_claim" } };
  }
  const applied = applyReelResult({ status: String(rows[0].status) }, parsed, mode);
  if (!applied.ok) return { http: 409, body: { ok: false } };
  const epoch = parsed.claimedAt ? new Date(parsed.claimedAt) : null;
  const updated = await sql`update reels set
    status = ${applied.status},
    video_url = ${applied.videoUrl},
    cover_url = ${applied.coverUrl},
    duration_s = ${applied.durationSeconds},
    external_ids = ${sql.json(applied.externalIds as postgres.JSONValue)},
    error = ${applied.error},
    published_at = case when ${applied.status} = 'published' then coalesce(published_at, now()) else published_at end,
    updated_at = now()
    where id = ${id} and status <> 'published'
      and (${epoch}::timestamptz is null or date_trunc('millisecond', claimed_at) = ${epoch}::timestamptz)
    returning id`;
  if (parsed.claimedAt && !updated.length) {
    return { http: 409, body: { ok: false, code: "stale_claim" } };
  }
  if (applied.videoUrl && rows[0].blog_post_id) {
    await sql`update social_posts set media_url = ${applied.videoUrl}, updated_at = now()
      where blog_post_id = ${rows[0].blog_post_id}
        and platform in ('youtube', 'tiktok')
        and status in ('queued', 'gated')`;
  }
  return { http: 200, body: { ok: true, status: applied.status, mode } };
}

export async function blockReel(id: string): Promise<string> {
  if (!UUID.test(id)) return "id";
  const rows = await db()`update reels set status = 'blocked',
    gate_result = ${db().json({ ok: false, reasons: ["blocked"] })}, updated_at = now()
    where id = ${id} and status <> 'published' returning id`;
  return rows.length ? "blocked" : "state";
}

export async function retryReel(id: string, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  if (!UUID.test(id)) return "id";
  const sql = db();
  const rows = await sql`select r.id, r.lang, r.status, r.captions, r.author_name, r.video_url, p.slug
    from reels r left join blog_posts p on p.id = r.blog_post_id where r.id = ${id}`;
  if (!rows.length) return "missing";
  const status = String(rows[0].status);
  if (status === "published" || status === "claimed") return "state";
  const tenantId = tenantIdFrom(env);
  const cfg = loadReelsConfig(tenantId);
  const social = loadSocialConfig(tenantId);
  const brand = loadTenant(tenantId);
  const lang = String(rows[0].lang) === "fr" ? "fr" : "en";
  const mode = voiceMode(String(rows[0].author_name), lang);
  const articleUrl = rows[0].slug ? `${brand.siteUrl}/blog/${rows[0].slug}?lang=${lang}` : "";
  const captions = (rows[0].captions ?? {}) as Record<string, string>;
  const reasons: string[] = [];
  for (const platform of cfg.enabledPlatforms) {
    const result = gateReelCaption({
      platform,
      lang,
      caption: String(captions[platform] ?? ""),
      aiNotice: noticeFor(cfg, lang),
      bannedWords: social.bannedWords,
      ownHosts: hostsFromSite(brand.siteUrl),
      articleUrl,
      linkPhrase: cfg.linkPhrase[lang],
      recentCaptions: [],
    });
    if (!result.ok) for (const reason of result.reasons) reasons.push(`${platform}:${reason}`);
  }
  if (reasons.length) {
    await sql`update reels set status = 'rejected', voice_mode = ${mode},
      gate_result = ${sql.json({ ok: false, reasons })}, updated_at = now() where id = ${id}`;
    return "rejected";
  }
  const nextStatus = rows[0].video_url ? "gated" : "planned";
  const last = await sql`select max(scheduled_at) as at from reels where id <> ${id}`;
  let cursor = new Date();
  const lastAt = ms(last[0]?.at);
  if (lastAt) {
    const earliest = lastAt + cfg.cooldownHours * 60 * 60 * 1000;
    if (earliest > cursor.getTime()) cursor = new Date(earliest - 1000);
  }
  const slot = nextStatus === "planned" ? nextSlot(cursor, cfg.postingSlots, cfg.timezone) : null;
  await sql`update reels set status = ${nextStatus}, voice_mode = ${mode},
    gate_result = ${sql.json({ ok: true })}, error = null, scheduled_at = coalesce(${slot}, scheduled_at), updated_at = now()
    where id = ${id} and status <> 'published'`;
  return nextStatus;
}
