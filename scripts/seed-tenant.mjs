import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Mandanten-Seeds nach den gemeinsamen Migrationen. Eigene Tabelle, damit ein
// geaenderter historischer Migrationsname die Seeds nicht erneut ausloest und
// umgekehrt. Neue Inhalte = neue Datei, bestehende Dateien werden nicht erneut ausgefuehrt.
export async function seedTenant(sql, tenantId, cwd = process.cwd()) {
  const dir = join(cwd, "tenants", tenantId, "seeds");
  await sql`create table if not exists tenant_seeds (name text primary key, applied_at timestamptz not null default now())`;
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    const key = `${tenantId}/${f}`;
    const done = await sql`select 1 from tenant_seeds where name = ${key}`;
    if (done.length) continue;
    const body = readFileSync(join(dir, f), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into tenant_seeds (name) values (${key})`;
    });
    console.log("Mandanten-Seed angewendet:", key);
  }
}
