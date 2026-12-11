import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { nextAuthor } from "../lib/authors.ts";
import { loadSocialConfig } from "../lib/social-config.ts";
import { PLATFORM_ENV, PLATFORMS, SOCIAL_ENV_NAMES } from "../lib/social-env.ts";

const root = new URL("..", import.meta.url).pathname;
const ids = readdirSync(join(root, "tenants")).filter((name) => statSync(join(root, "tenants", name)).isDirectory());

function cfg(id) {
  return JSON.parse(readFileSync(join(root, "tenants", id, "config.json"), "utf8"));
}

// Erwartungswerte kommen aus den eigenen Dateien des Mandanten, nicht aus
// einer zentralen Tabelle: Der Geschäftsführer steht im Impressum des
// Mandanten (zweite, unabhängige Datei), der Blog-Slot im systemd-Zeitplan.
function directorOf(id) {
  const html = readFileSync(join(root, "tenants", id, "public", "impressum.html"), "utf8");
  const m = /Managing director \/ Gérant: ([^,<]+)/.exec(html);
  assert.ok(m, `${id}: kein Geschäftsführer im Impressum`);
  return m[1].trim();
}

function blogSlotOf(id) {
  const file = join(root, "workers", "tenant-reels", "systemd", "slots", `blog-${id}.conf`);
  if (!existsSync(file)) return null;
  const m = /OnCalendar=\*-\*-\* (\d{2}:\d{2}):00/.exec(readFileSync(file, "utf8"));
  return m ? m[1] : null;
}

test("Social-Dateien laden, Erwartungen aus den Dateien des Mandanten", () => {
  assert.ok(ids.includes("adtec") && ids.includes("nhy"));
  for (const id of ids) {
    const social = loadSocialConfig(id, root);
    const raw = readFileSync(join(root, "tenants", id, "social.json"), "utf8");
    const impressum = readFileSync(join(root, "tenants", id, "public", "impressum.html"), "utf8");
    // Plattformweit gleiche Werte (keine Mandantenwerte).
    assert.deepEqual(social.languages, ["en", "fr"]);
    assert.equal(social.timezone, "Europe/Berlin");
    assert.equal(social.linkPolicy, "own-site");
    assert.equal(social.aiNotice.en, "Written by AI, assisted by {author}");
    assert.equal(social.aiNotice.fr, "Rédigé par une IA, assisté par {author}");
    // Autoren: Herausgeber plattformweit; zweiter Autor ist der
    // Geschäftsführer aus dem Impressum desselben Mandanten.
    assert.equal(social.authors[0].name, "Salomon Owona");
    assert.equal(social.authors[0].url, "https://ndasi.com");
    assert.ok(impressum.includes(social.authors[0].name), `${id}: Herausgeber fehlt im Impressum`);
    assert.equal(social.authors[1].name, directorOf(id), `${id}: Geschäftsführer`);
    assert.equal(social.authors[1].role, "Managing director / Gérant");
    assert.equal(social.authors[1].url, null);
    assert.equal(nextAuthor(social.authors, null).name, social.authors[0].name);
    assert.equal(nextAuthor(social.authors, social.authors[0].name).name, social.authors[1].name);
    assert.equal(nextAuthor(social.authors, social.authors[1].name).name, social.authors[0].name);
    // Blog-Slot gegen den eigenen systemd-Zeitplan, wo einer existiert.
    const slot = blogSlotOf(id);
    if (slot !== null) assert.equal(social.blogSlot, slot, `${id}: Blog-Slot`);
    for (const platform of PLATFORMS) {
      assert.deepEqual(social.platforms[platform].requiredEnv, [...PLATFORM_ENV[platform].vars]);
      assert.deepEqual(social.platforms[platform].optionalEnv, [...PLATFORM_ENV[platform].optional]);
    }
    assert.equal(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(raw), false);
    assert.equal(/\+\d{7,}/.test(raw), false);
    for (const other of ids) {
      if (other === id) continue;
      assert.equal(raw.includes(cfg(other).name), false, id);
    }
    if (social.enabledPlatforms.length > 0) {
      // Aktiver Mandant: echte Freigaben des plattformweiten KI-Hinweises
      // (Freigabestand vom 03.12.2026), alle Plattformen an, Handles im
      // Repo noch TODO-Platzhalter, Bildkontext Kamerun-Regel.
      assert.equal(social.aiNoticeReview, "approved 2026-12-03");
      assert.equal(social.authorNote, "confirmed 2026-12-03");
      assert.deepEqual(social.enabledPlatforms, [...PLATFORMS]);
      assert.match(social.imageContext, /Cameroon/);
      assert.equal(social.imageContext.includes("Western suburban"), true);
      for (const platform of PLATFORMS) {
        assert.equal(social.platforms[platform].handle.startsWith("TODO_"), true, platform);
      }
    } else {
      // Inaktiver Mandant (z. B. Ring-0-Demo): keine Plattform an, keine
      // vorgetäuschten Freigaben (TODO-Marker statt approved/confirmed),
      // Handles als Platzhalter markiert, keine echten Zugänge.
      assert.deepEqual(social.enabledPlatforms, []);
      assert.ok(social.aiNoticeReview.includes("TODO_OWNER_REVIEW"), `${id}: Review-Platzhalter fehlt`);
      assert.equal(/^approved /.test(social.aiNoticeReview), false, `${id}: Freigabe vorgetäuscht`);
      assert.ok(social.authorNote.includes("TODO_OWNER_CONFIRM"), `${id}: Bestätigungs-Platzhalter fehlt`);
      assert.equal(/^confirmed /.test(social.authorNote), false, `${id}: Bestätigung vorgetäuscht`);
      for (const platform of PLATFORMS) {
        const handle = social.platforms[platform].handle;
        assert.ok(handle.startsWith("TODO_") || handle.includes("DISABLED"), `${id}/${platform}: Handle ist kein Platzhalter`);
      }
    }
  }
});

test("Doku nennt jede Variable, Cron-Beispiel bleibt ohne Geheimnis", () => {
  const doc = readFileSync(join(root, "docs", "SOCIAL.md"), "utf8");
  for (const name of SOCIAL_ENV_NAMES) assert.equal(doc.includes(name), true, name);
  assert.match(doc, /Pinterest API v5/);
  assert.match(doc, /SOCIAL_TEST_MODE/);
  const vercel = readFileSync(join(root, "vercel.json"), "utf8");
  assert.equal(vercel.includes("crons"), false);
  const cron = readFileSync(join(root, "ops", "contabo", "crontab.example"), "utf8");
  const lines = cron.split("\n").filter((line) => line.includes("/api/jobs/blog") || line.includes("/api/jobs/social"));
  assert.equal(lines.length, 4);
  assert.equal(lines.every((line) => line.includes("Bearer ${CRON_SECRET}")), true);
  assert.equal(/Bearer [A-Za-z0-9]/.test(lines.join("\n")), false);
});
