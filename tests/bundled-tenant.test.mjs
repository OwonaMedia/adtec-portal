import test from "node:test";
import assert from "node:assert/strict";
import { readTenantFile } from "../lib/bundled-tenant.ts";
import { jobErrorCode, redactSecrets } from "../lib/job-log.ts";
import { extractTenantSources } from "../lib/topic-source.ts";
import { loadSocialConfig } from "../lib/social-config.ts";

const missing = "/tmp/portal-missing-cwd";

test("ohne Dateien im cwd lädt die beim Build eingebettete Konfiguration", () => {
  const id = process.env.TENANT_ID;
  assert.ok(id === "adtec" || id === "nhy");
  for (const file of ["config.json", "social.json", "reels.json"]) {
    const raw = readTenantFile(id, file, missing);
    assert.equal(typeof raw, "object");
    assert.ok(raw);
  }
  const social = loadSocialConfig(id, missing);
  assert.equal(social.aiNotice.en, "Written by AI, assisted by {author}");
  assert.equal(social.aiNoticeReview, "approved 2026-12-03");
  assert.throws(() => readTenantFile(id === "adtec" ? "nhy" : "adtec", "social.json", missing), /Mandantendatei/);
});

test("fehlende HTML-Seiten werfen nicht", () => {
  assert.deepEqual(extractTenantSources(process.env.TENANT_ID, missing, ["services.html", "index.html"]), []);
  assert.deepEqual(extractTenantSources(process.env.TENANT_ID, missing, null), []);
});

test("Job-Log nennt den Code und keinen Zugang", () => {
  const url = "postgres://app:s3cret-token@db.example:54323/portal?sslmode=require";
  const text = redactSecrets(`connect ${url} Bearer abc.def token=abc`);
  assert.equal(text.includes("s3cret-token"), false);
  assert.equal(text.includes("abc.def"), false);
  assert.match(text, /postgres:\/\/\*\*\*@/);
  assert.equal(jobErrorCode(new Error("Mandantendatei tenants/adtec/social.json fehlt")), "config");
  assert.equal(jobErrorCode(new Error("DATABASE_URL ist nicht gesetzt.")), "database");
  assert.equal(jobErrorCode(new Error("generation failed")), "failed");
});
