import test from "node:test";
import assert from "node:assert/strict";
import { migrationDecision } from "../scripts/migrate-policy.mjs";

const BASE = { TENANT_ID: "adtec", DATABASE_URL: "postgres://app:secret@127.0.0.1:5432/portal" };

test("MIGRATE_ON_BUILD=0 verhindert die Migration auch in Produktion", () => {
  const d = migrationDecision({ ...BASE, VERCEL_ENV: "production", MIGRATE_ON_BUILD: "0" });
  assert.equal(d.run, false);
  assert.equal(d.fail, false);
  assert.match(d.reason, /MIGRATE_ON_BUILD=0/);
});

test("MIGRATE_ON_BUILD=0 verhindert die Migration auch ohne Vercel-Umgebung (Coolify)", () => {
  const d = migrationDecision({ ...BASE, MIGRATE_ON_BUILD: "0" });
  assert.equal(d.run, false);
  assert.equal(d.fail, false);
});

test("ohne MIGRATE_ON_BUILD migriert ein Produktions-Build wie bisher", () => {
  const d = migrationDecision({ ...BASE, VERCEL_ENV: "production" });
  assert.equal(d.run, true);
});

test("ohne MIGRATE_ON_BUILD und ohne Vercel migriert der Build wie bisher", () => {
  const d = migrationDecision({ ...BASE });
  assert.equal(d.run, true);
});

test("Preview-Builds migrieren weiterhin nicht von allein", () => {
  const d = migrationDecision({ ...BASE, VERCEL_ENV: "preview" });
  assert.equal(d.run, false);
  assert.equal(d.fail, false);
});

test("MIGRATE_ON_BUILD=1 erzwingt die Migration weiterhin auch in Preview", () => {
  const d = migrationDecision({ ...BASE, VERCEL_ENV: "preview", MIGRATE_ON_BUILD: "1" });
  assert.equal(d.run, true);
});

test("fehlende DATABASE_URL ueberspringt die Migration ohne Fehler", () => {
  const d = migrationDecision({ TENANT_ID: "adtec" });
  assert.equal(d.run, false);
  assert.equal(d.fail, false);
});

test("fehlende TENANT_ID ist ein Fehler", () => {
  const d = migrationDecision({ DATABASE_URL: BASE.DATABASE_URL });
  assert.equal(d.run, false);
  assert.equal(d.fail, true);
});
