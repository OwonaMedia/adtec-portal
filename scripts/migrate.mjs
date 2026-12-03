// Wiederholbare Migration: legt Tabellen nur an, wenn der Dateiname noch nicht in schema_migrations steht.
// Es gibt keine Pruefsumme. Eine bereits eingetragene Datei wird nie erneut ausgefuehrt, auch wenn sich der Text aendert.
import postgres from "postgres";
import { readdirSync, readFileSync } from "node:fs";
import { migrationDecision } from "./migrate-policy.mjs";
import { postgresOptions } from "./pg-options.mjs";
import { seedTenant } from "./seed-tenant.mjs";

const decision = migrationDecision();
if (decision.fail) {
  console.error(decision.reason);
  process.exit(1);
}
if (!decision.run) {
  console.log("Migration übersprungen:", decision.reason);
  process.exit(0);
}

const sql = postgres(process.env.DATABASE_URL, postgresOptions(process.env.DATABASE_URL, { max: 1 }));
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
  await seedTenant(sql, decision.tenantId);
} finally {
  await sql.end();
}
