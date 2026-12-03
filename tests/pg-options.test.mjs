import test from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { postgresOptions as appOptions } from "../lib/db.ts";
import { postgresOptions as scriptOptions } from "../scripts/pg-options.mjs";

test("sslmode=require schaltet TLS und behält Port 443", async () => {
  const url = "postgres://app:secret@127.0.0.1:443/portal?sslmode=require";
  const fromApp = appOptions(url, { max: 1, connect_timeout: 1, idle_timeout: 0 });
  const fromScript = scriptOptions(url, { max: 1, connect_timeout: 1, idle_timeout: 0 });
  assert.equal(fromApp.ssl, "require");
  assert.equal(fromScript.ssl, "require");
  const sql = postgres(url, fromApp);
  try {
    assert.equal(sql.options.ssl, "require");
    assert.deepEqual(sql.options.port, [443]);
    assert.equal(sql.options.host[0], "127.0.0.1");
  } finally {
    await sql.end({ timeout: 1 });
  }
});

test("der Treiber liest sslmode=require auch ohne gesetzte ssl-Option", async () => {
  const url = "postgres://app:secret@127.0.0.1:443/portal?sslmode=require";
  const sql = postgres(url, { max: 1, connect_timeout: 1, idle_timeout: 0 });
  try {
    assert.equal(sql.options.ssl, "require");
    assert.deepEqual(sql.options.port, [443]);
  } finally {
    await sql.end({ timeout: 1 });
  }
});

test("sslmode=require auf Port 54323 wirft beim Lesen nicht", async () => {
  const url = "postgres://app:s3cret-token@127.0.0.1:54323/portal?sslmode=require";
  const options = appOptions(url, { max: 1, connect_timeout: 1, idle_timeout: 0 });
  assert.equal(options.ssl, "require");
  assert.equal(scriptOptions(url, { max: 1 }).ssl, "require");
  const sql = postgres(url, options);
  try {
    assert.equal(sql.options.ssl, "require");
    assert.deepEqual(sql.options.port, [54323]);
  } finally {
    await sql.end({ timeout: 1 });
  }
});

test("ohne sslmode bleibt die Verbindung ohne TLS-Zwang", () => {
  const url = "postgres://app:secret@127.0.0.1:5432/portal";
  assert.equal(appOptions(url, { max: 1 }).ssl, undefined);
  assert.equal(scriptOptions(url, { max: 1 }).ssl, undefined);
});
