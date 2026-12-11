// Wegwerf-Datenbank auf demselben lokalen Server. Keine Echtdaten, keine fremden Hosts.
// Prüft den Roundtrip des Blog-CMS: Migration 0027 (Status 'archived' + Spalte
// service_slug), Beitrag anlegen, veröffentlichen, archivieren, wiederherstellen.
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

test("Blog-CMS: anlegen, veroeffentlichen, archivieren, wiederherstellen", { skip: skip && "nur lokale Postgres" }, async () => {
  const name = "portal_blog";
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
    const col = await sql`select 1 from information_schema.columns where table_name = 'blog_posts' and column_name = 'service_slug'`;
    assert.equal(col.length, 1, "Migration 0027 hat service_slug nicht angelegt");

    // lib/db liest aus DATABASE_URL.
    process.env.DATABASE_URL = dbUrl;
    process.env.TENANT_ID = "adtec";
    const { createBlogPost, setBlogStatus, blogPostBySlug } = await import("../lib/blog-admin");
    const created = await createBlogPost({
      titleEn: "Test post",
      titleFr: "Article de test",
      excerptEn: "Short",
      excerptFr: "Court",
      bodyEn: "First paragraph.\n\nSecond paragraph.",
      bodyFr: "Premier paragraphe.\n\nDeuxième paragraphe.",
      categorySlug: "planning",
      serviceSlug: "house-construction",
      coverImageUrl: null,
      authorName: "Test Owner",
      status: "draft",
    });
    assert.equal(created.ok, true, "Anlegen schlug fehl");
    if (!created.ok) return;
    assert.equal(created.slug, "test-post");
    let rows = await blogPostBySlug("test-post");
    assert.equal(rows.length, 2, "beide Sprachzeilen angelegt");
    assert.equal(rows[0].status, "draft");
    assert.equal(rows[0].serviceSlug, "house-construction");

    assert.equal(await setBlogStatus("test-post", "published"), 2);
    rows = await blogPostBySlug("test-post");
    assert.equal(rows[0].status, "published");
    assert.ok(rows[0].publishedAt, "published_at gesetzt");

    assert.equal(await setBlogStatus("test-post", "archived"), 2);
    rows = await blogPostBySlug("test-post");
    assert.equal(rows[0].status, "archived");

    assert.equal(await setBlogStatus("test-post", "published"), 2);
    rows = await blogPostBySlug("test-post");
    assert.equal(rows[0].status, "published");
    assert.equal(await setBlogStatus("test-post", "published"), 0, "zweiter Wechsel ändert nichts");
  } finally {
    // Der lib/db-Pool (lib/blog-admin) muss geschlossen werden, sonst hält er
    // die Node-Event-Loop am Leben und node --test beendet den Prozess nie
    // (CI-Hänger seit PR #15, derselbe Leak wie in site-themes).
    const { closeDb } = await import("../lib/db");
    await closeDb();
    await sql.end();
    await admin.end();
  }
});
