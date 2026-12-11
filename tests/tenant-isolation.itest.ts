// Zwei Wegwerf-Datenbanken auf demselben lokalen Server. Keine Echtdaten, keine fremden Hosts.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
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

test("Mandant A sieht keine Zeile und keinen Wissenstext von Mandant B", { skip: skip && "nur lokale Postgres" }, async () => {
  const names = ["portal_iso_a", "portal_iso_b"] as const;
  const admin = postgres(url, { max: 1, connect_timeout: 10 });
  const open: Array<{ end: () => Promise<unknown> }> = [];
  try {
    for (const name of names) {
      await admin.unsafe(`drop database if exists ${name}`);
      await admin.unsafe(`create database ${name}`);
    }
    const runs: Array<[string, string]> = [["portal_iso_a", "adtec"], ["portal_iso_b", "nhy"]];
    for (const [dbName, id] of runs) {
      const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
        env: { ...process.env, DATABASE_URL: withDb(url, dbName), TENANT_ID: id, VERCEL_ENV: "", MIGRATE_ON_BUILD: "" },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, (r.stdout || "") + (r.stderr || ""));
    }
    const a = postgres(withDb(url, "portal_iso_a"), { max: 1, connect_timeout: 10 });
    const b = postgres(withDb(url, "portal_iso_b"), { max: 1, connect_timeout: 10 });
    open.push(a, b);
    await a`insert into users (email, name, password_hash, role) values ('iso-a@example.test', 'Fictitious A', 'x', 'client')`;
    const seen = await b`select count(*)::int n from users where email = 'iso-a@example.test'`;
    assert.equal(seen[0].n, 0);
    const adtec = JSON.parse(readFileSync("tenants/adtec/config.json", "utf8")) as { legalName: string };
    const nhy = JSON.parse(readFileSync("tenants/nhy/config.json", "utf8")) as { legalName: string };
    const count = async (sql: typeof a, legal: string) =>
      (await sql`select count(*)::int n from knowledge where body ilike ${"%" + legal + "%"}`)[0].n as number;
    assert.ok(await count(a, adtec.legalName) > 0);
    assert.equal(await count(b, adtec.legalName), 0);
    assert.ok(await count(b, nhy.legalName) > 0);
    assert.equal(await count(a, nhy.legalName), 0);
  } finally {
    for (const sql of open) await sql.end();
    for (const name of names) await admin.unsafe(`drop database if exists ${name}`);
    await admin.end();
  }
});

