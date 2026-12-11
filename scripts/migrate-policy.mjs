import { readTenantId } from "./tenant-id.mjs";

// Vercel setzt VERCEL_ENV auf production, preview oder development.
// Preview-Builds duerfen keine Datenbank anfassen, auch wenn DATABASE_URL gesetzt ist.
// MIGRATE_ON_BUILD steuert die Migration im Build dreistufig:
// - "0": nie migrieren. Der Build bleibt rein, die Migration laeuft als bewusster
//   Release-Schritt (npm run release:migrate, docs/ops/release-prozess.md).
// - "1": immer migrieren, auch ausserhalb der Produktion.
// - nicht gesetzt: nur Produktions-Builds migrieren (bisheriges Verhalten).
export function migrationDecision(env = process.env) {
  let tenantId = null;
  try {
    tenantId = readTenantId(env);
  } catch (e) {
    return { run: false, fail: true, reason: e instanceof Error ? e.message : String(e), tenantId };
  }
  if (!env.DATABASE_URL) return { run: false, fail: false, reason: "DATABASE_URL fehlt", tenantId };
  if (env.MIGRATE_ON_BUILD === "0") {
    return {
      run: false,
      fail: false,
      reason: "MIGRATE_ON_BUILD=0: keine Migration im Build. Bewusster Release-Schritt: npm run release:migrate",
      tenantId,
    };
  }
  const vercelEnv = env.VERCEL_ENV;
  if (vercelEnv && vercelEnv !== "production" && env.MIGRATE_ON_BUILD !== "1") {
    return {
      run: false,
      fail: false,
      reason: `VERCEL_ENV=${vercelEnv}: Migrationen nur bei production oder mit MIGRATE_ON_BUILD=1`,
      tenantId,
    };
  }
  return { run: true, fail: false, reason: "ok", tenantId };
}
