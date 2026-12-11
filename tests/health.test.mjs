import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP_VERSION, healthReport } from "../lib/health.ts";

test("Health-Bericht: Form status/app/schema bei erreichbarer Datenbank", async () => {
  const { report, httpStatus } = await healthReport(async () => "0028_reels_script_length.sql");
  assert.equal(httpStatus, 200);
  assert.equal(report.status, "ok");
  assert.equal(report.app, APP_VERSION);
  assert.equal(typeof report.app, "string");
  assert.notEqual(report.app, "");
  assert.equal(report.schema, "0028_reels_script_length.sql");
});

test("Health-Bericht: leere Migrations-Tabelle ergibt schema null, status ok", async () => {
  const { report, httpStatus } = await healthReport(async () => null);
  assert.equal(httpStatus, 200);
  assert.equal(report.status, "ok");
  assert.equal(report.schema, null);
});

test("Health-Bericht: DB-Fehler ergibt status error und HTTP 503, ohne Interna", async () => {
  const { report, httpStatus } = await healthReport(async () => {
    throw new Error("postgres://app:secret@127.0.0.1:5432/portal");
  });
  assert.equal(httpStatus, 503);
  assert.equal(report.status, "error");
  assert.equal(report.schema, null);
  assert.equal(JSON.stringify(report).includes("secret"), false);
  assert.equal(JSON.stringify(report).includes("postgres://"), false);
});

test("App-Version kommt aus der package.json, solange APP_VERSION nicht gesetzt ist", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  if (process.env.APP_VERSION === undefined) assert.equal(APP_VERSION, pkg.version);
});
