// Wegwerf-Datenbank auf demselben lokalen Server. Keine Echtdaten, keine fremden Hosts.
// Prüft den Roundtrip der Stil-Wahl: Migration 0026 anlegen, Zeile schreiben,
// loadTheme lesen, ungültiger Wert fällt auf Klassisch zurück.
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

test("Stil-Wahl: speichern, lesen, ungueltig faellt auf Klassisch zurueck", { skip: skip && "nur lokale Postgres" }, async () => {
  const name = "portal_theme";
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
    const has = await sql`select 1 from information_schema.tables where table_name = 'site_settings'`;
    assert.equal(has.length, 1, "Migration 0026 hat site_settings nicht angelegt");

    // loadTheme liest über lib/db aus DATABASE_URL.
    process.env.DATABASE_URL = dbUrl;
    const { loadTheme } = await import("../lib/site-content");
    assert.equal(await loadTheme(), "classic", "ohne Zeile gilt Klassisch");
    await sql`insert into site_settings (key, value) values ('theme', 'midnight')
      on conflict (key) do update set value = excluded.value`;
    assert.equal(await loadTheme(), "midnight", "gespeicherter Stil wird gelesen");
    await sql`update site_settings set value = 'pink' where key = 'theme'`;
    assert.equal(await loadTheme(), "classic", "ungueltiger Wert faellt auf Klassisch zurueck");
    await sql`delete from site_settings where key = 'theme'`;
    assert.equal(await loadTheme(), "classic", "nach Loeschen gilt wieder Klassisch");
  } finally {
    // Der lib/db-Pool (loadTheme) muss VOR dem DROP DATABASE geschlossen werden:
    // Er hält sonst eine Verbindung in die Wegwerf-DB und das Drop schlägt fehl.
    // Ohne closeDb() hält der Pool die Node-Event-Loop am Leben und node --test
    // beendet den Prozess nie (CI-Hänger seit PR #15).
    const { closeDb } = await import("../lib/db");
    await closeDb();
    await sql.end();
    await admin.unsafe(`drop database if exists ${name}`);
    await admin.end();
  }
});
