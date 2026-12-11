// Bewusster Release-Schritt: Datenbank-Migration fuer genau einen Mandanten.
// Ablauf und Regeln stehen in docs/ops/release-prozess.md:
// Backup pruefen -> Migration -> Smoke/Health -> Deploy -> Backzeit.
// Vor der Migration wird ein frischer Mandanten-Dump gesucht. Auf dem Contabo-Server
// existiert /root/backups/tenant-pg/<tenant>/ (Timer tenant-pg-backup, taeglich 03:45);
// dort ist ein Dump juenger als 24 h Pflicht, sonst bricht der Schritt ab.
// Auf Rechnern ohne dieses Verzeichnis (Vercel-Build, Entwicklung) warnt der Check nur,
// damit der Schritt ueberall lauffaehig bleibt.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readTenantId } from "./tenant-id.mjs";

const BACKUP_ROOT = "/root/backups/tenant-pg";
const MAX_BACKUP_AGE_MS = 24 * 60 * 60 * 1000;

function newestDump(dir) {
  if (!existsSync(dir)) return null;
  let best = null;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".dump")) continue;
    const st = statSync(join(dir, name));
    if (!st.isFile()) continue;
    if (!best || st.mtimeMs > best.mtimeMs) best = { name, mtimeMs: st.mtimeMs };
  }
  return best;
}

let tenantId;
try {
  tenantId = readTenantId();
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL fehlt. Ohne Verbindungsziel keine Migration.");
  process.exit(1);
}

if (existsSync(BACKUP_ROOT)) {
  const dump = newestDump(join(BACKUP_ROOT, tenantId));
  const ageMs = dump ? Date.now() - dump.mtimeMs : Infinity;
  if (!dump || ageMs > MAX_BACKUP_AGE_MS) {
    console.error(
      `Abbruch: Kein frischer Dump fuer Mandant "${tenantId}" in ${join(BACKUP_ROOT, tenantId)} ` +
        "(juenger als 24 h). Erst das Mandanten-Backup laufen lassen, dann erneut starten.",
    );
    process.exit(1);
  }
  console.log(`Backup ok: ${dump.name} (${Math.round(ageMs / 60000)} Minuten alt).`);
} else {
  console.warn(
    `WARNUNG: ${BACKUP_ROOT} existiert auf diesem Rechner nicht. Backup-Pruefung uebersprungen. ` +
      "Auf dem Contabo-Server ist ein frischer Dump vor jeder Migration Pflicht (docs/ops/release-prozess.md).",
  );
}

// Der ausdrueckliche Release-Schritt hebt den Build-Opt-out auf: MIGRATE_ON_BUILD=1
// erzwingt die Migration auch dort, wo Builds mit MIGRATE_ON_BUILD=0 laufen.
const migratePath = fileURLToPath(new URL("./migrate.mjs", import.meta.url));
const result = spawnSync(process.execPath, [migratePath], {
  stdio: "inherit",
  env: { ...process.env, MIGRATE_ON_BUILD: "1" },
});
if (result.error) {
  console.error("Migration konnte nicht gestartet werden:", result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
