import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import config from "../generated/config.json";
import reels from "../generated/reels.json";
import social from "../generated/social.json";

// prepare-tenant schreibt diese drei Dateien aus tenants/<TENANT_ID>/ vor dem Build.
// Der Import hängt sie ins Serverless-Bundle. Ein Laufzeitpfad über process.cwd() ist dort oft leer.
const FILES = {
  "config.json": config,
  "social.json": social,
  "reels.json": reels,
} as const;

export type TenantFileName = keyof typeof FILES;

export function readTenantFile(id: string, file: TenantFileName, cwd = process.cwd()): unknown {
  const logical = join("tenants", id, file);
  const path = join(cwd, logical);
  try {
    if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    // Kaputte oder fehlende Laufzeitkopie: die beim Build eingebettete Datei gilt.
  }
  if ((process.env.TENANT_ID ?? "").trim() === id) return structuredClone(FILES[file]);
  throw new Error(`Mandantendatei ${logical} fehlt`);
}
