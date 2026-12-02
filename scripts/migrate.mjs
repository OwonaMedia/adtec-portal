// Wiederholbare Migration: legt Tabellen nur an, wenn sie fehlen.
import postgres from "postgres";
import { readdirSync, readFileSync } from "node:fs";

const url = process.env.DATABASE_URL;
if (!url) {
  console.warn("DATABASE_URL fehlt: Migration übersprungen.");
  process.exit(0);
}
const sql = postgres(url, { max: 1 });
try {
  await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const files = readdirSync(new URL("../migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    const done = await sql`select 1 from schema_migrations where name = ${f}`;
    if (done.length) continue;
    const body = readFileSync(new URL(`../migrations/${f}`, import.meta.url), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into schema_migrations (name) values (${f})`;
    });
    console.log("Migration angewendet:", f);
  }
} finally {
  await sql.end();
}
