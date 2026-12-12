// Wegwerf-Datenbank auf demselben lokalen Server. Keine Echtdaten, keine fremden Hosts.
// Prüft listPublished (Blog-Liste /blog): Ein Beitrag mit Reel in der reels-Tabelle
// liefert seine video_url (neuestes Reel mit gesetzter URL, gleiches Lateral-Muster
// wie postsBySlug auf der Artikelseite), ein Beitrag ohne Reel bzw. mit Reel ohne
// video_url liefert null – die Liste zeigt dann weiter das Cover-Bild.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import postgres from "postgres";

const url = process.env.DATABASE_URL ?? "";
function hostOf(value: string): string {
  try { return new URL(value).hostname; } catch { return ""; }
}
const local = ["localhost", "127.0.0.1", "::1"].includes(hostOf(url));
const skip = !local;

function withDb(value: string, name: string): string {
  const u = new URL(value);
  u.pathname = "/" + name;
  return u.toString();
}

const VIDEO_URL = "https://example.com/reels/reel-post.mp4";

test("Blog-Liste: listPublished liefert video_url aus reels, sonst null", { skip: skip && "nur lokale Postgres" }, async () => {
  const name = "portal_blog_read";
  const admin = postgres(url, { max: 1, connect_timeout: 10 });
  const dbUrl = withDb(url, name);
  const sql = postgres(dbUrl, { max: 1, connect_timeout: 10 });
  try {
    await admin.unsafe(`drop database if exists ${name}`);
    await admin.unsafe(`create database ${name}`);
    const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
      env: { ...process.env, DATABASE_URL: dbUrl, TENANT_ID: "adtec", VERCEL_ENV: "", MIGRATE_ON_BUILD: "" },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, (r.stdout || "") + (r.stderr || ""));

    // lib/db liest aus DATABASE_URL.
    process.env.DATABASE_URL = dbUrl;
    process.env.TENANT_ID = "adtec";
    const { createBlogPost, setBlogStatus } = await import("../lib/blog-admin");
    const { listPublished } = await import("../lib/blog-read");

    async function publishedPost(titleEn: string, titleFr: string) {
      const created = await createBlogPost({
        titleEn, titleFr,
        excerptEn: "Short", excerptFr: "Court",
        bodyEn: "First paragraph.\n\nSecond paragraph.",
        bodyFr: "Premier paragraphe.\n\nDeuxième paragraphe.",
        categorySlug: "planning",
        serviceSlug: null,
        coverImageUrl: "https://example.com/covers/post.jpg",
        authorName: "Test Owner",
        status: "draft",
      });
      assert.equal(created.ok, true, "Anlegen schlug fehl");
      if (!created.ok) throw new Error("createBlogPost failed");
      assert.equal(await setBlogStatus(created.slug, "published"), 2);
      return created.slug;
    }

    const reelSlug = await publishedPost("Reel post", "Article avec reel");
    const plainSlug = await publishedPost("Plain post", "Article sans reel");

    const rowsOf = async (slug: string) =>
      await sql`select id, lang from blog_posts where slug = ${slug}`;
    const reelRows = await rowsOf(reelSlug);
    const plainRows = await rowsOf(plainSlug);
    const reelEn = reelRows.find((row) => row.lang === "en");
    const plainEn = plainRows.find((row) => row.lang === "en");
    assert.ok(reelEn && plainEn, "EN-Zeilen beider Beiträge vorhanden");

    // Echtes Datenformat der reels-Tabelle (Migration 0022): ein Reel je
    // Beitrags-Zeile, video_url erst nach dem Rendern gesetzt.
    await sql`insert into reels (blog_post_id, lang, author_name, voice_mode, script, scene_plan, captions, status, video_url)
      values (${reelEn.id}, 'en', 'Test Owner', 'generic_tts', 'Hook sentence.', '[]'::jsonb, '{}'::jsonb, 'published', ${VIDEO_URL})`;
    await sql`insert into reels (blog_post_id, lang, author_name, voice_mode, script, scene_plan, captions, status, video_url)
      values (${plainEn.id}, 'en', 'Test Owner', 'generic_tts', 'Hook sentence.', '[]'::jsonb, '{}'::jsonb, 'planned', null)`;

    const list = await listPublished();
    const reelPost = list.find((row) => row.slug === reelSlug && row.lang === "en");
    const plainPost = list.find((row) => row.slug === plainSlug && row.lang === "en");
    assert.ok(reelPost && plainPost, "beide Beiträge in der Liste");
    assert.equal(reelPost.videoUrl, VIDEO_URL, "Beitrag mit Reel liefert die video_url");
    assert.equal(reelPost.coverImageUrl, "https://example.com/covers/post.jpg", "Cover bleibt als Poster erhalten");
    assert.equal(plainPost.videoUrl, null, "Reel ohne video_url und fehlendes Reel liefern null");
  } finally {
    // Pool von lib/db schliessen, sonst haelt er die Event-Loop am Leben
    // (derselbe Leak wie in blog-admin.itest.ts).
    const { closeDb } = await import("../lib/db");
    await closeDb();
    await sql.end();
    await admin.end();
  }
});
