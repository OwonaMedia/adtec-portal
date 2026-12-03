import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { nextAuthor } from "../lib/authors.ts";
import { loadSocialConfig } from "../lib/social-config.ts";
import { PLATFORM_ENV, PLATFORMS, SOCIAL_ENV_NAMES } from "../lib/social-env.ts";

const root = new URL("..", import.meta.url).pathname;
const ids = readdirSync(join(root, "tenants")).filter((name) => statSync(join(root, "tenants", name)).isDirectory());

function cfg(id) {
  return JSON.parse(readFileSync(join(root, "tenants", id, "config.json"), "utf8"));
}

const directors = {
  adtec: "Etuge Lovert",
  nhy: "Ronald Akwo Ghong",
};

test("beide Social-Dateien laden, mit Rotation und ohne fremden Namen", () => {
  assert.ok(ids.includes("adtec") && ids.includes("nhy"));
  for (const id of ids) {
    const social = loadSocialConfig(id, root);
    const raw = readFileSync(join(root, "tenants", id, "social.json"), "utf8");
    assert.deepEqual(social.languages, ["en", "fr"]);
    assert.equal(social.timezone, "Europe/Berlin");
    assert.equal(social.linkPolicy, "own-site");
    assert.equal(social.aiNotice.en, "Written by AI, assisted by {author}");
    assert.equal(social.aiNotice.fr, "Rédigé par une IA, assisté par {author}");
    assert.equal(social.aiNoticeReview, "approved 2026-12-03");
    assert.equal(social.authorNote, "confirmed 2026-12-03");
    assert.equal(social.blogSlot, id === "nhy" ? "08:35" : "07:45");
    assert.match(social.imageContext, /Cameroon/);
    assert.equal(social.imageContext.includes("Western suburban"), true);
    assert.equal(social.authors[0].name, "Salomon Owona");
    assert.equal(social.authors[0].url, "https://ndasi.com");
    assert.equal(social.authors[1].name, directors[id]);
    assert.equal(social.authors[1].role, "Managing director / Gérant");
    assert.equal(social.authors[1].url, null);
    assert.deepEqual(social.enabledPlatforms, [...PLATFORMS]);
    for (const platform of PLATFORMS) {
      assert.equal(social.platforms[platform].handle.startsWith("TODO_"), true, platform);
      assert.deepEqual(social.platforms[platform].requiredEnv, [...PLATFORM_ENV[platform].vars]);
      assert.deepEqual(social.platforms[platform].optionalEnv, [...PLATFORM_ENV[platform].optional]);
    }
    assert.equal(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(raw), false);
    assert.equal(/\+\d{7,}/.test(raw), false);
    for (const other of ids) {
      if (other === id) continue;
      assert.equal(raw.includes(cfg(other).name), false, id);
    }
    assert.equal(nextAuthor(social.authors, null).name, "Salomon Owona");
    assert.equal(nextAuthor(social.authors, social.authors[0].name).name, directors[id]);
    assert.equal(nextAuthor(social.authors, directors[id]).name, "Salomon Owona");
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
