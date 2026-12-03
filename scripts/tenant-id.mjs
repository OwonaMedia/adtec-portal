import { existsSync } from "node:fs";
import { join } from "node:path";

export const TENANT_ID_RE = /^[a-z][a-z0-9-]{0,40}$/;

export function readTenantId(env = process.env) {
  const id = (env.TENANT_ID ?? "").trim();
  if (!TENANT_ID_RE.test(id)) {
    throw new Error(
      `TENANT_ID fehlt oder ist ungueltig (${JSON.stringify(env.TENANT_ID ?? "")}). Setzen Sie TENANT_ID auf den Ordnernamen unter tenants/.`,
    );
  }
  const cfg = join(process.cwd(), "tenants", id, "config.json");
  if (!existsSync(cfg)) throw new Error(`Unbekannte TENANT_ID "${id}": ${cfg} fehlt.`);
  return id;
}
