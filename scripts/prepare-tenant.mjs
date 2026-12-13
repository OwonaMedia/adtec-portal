import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readTenantId } from "./tenant-id.mjs";

// Dateien, die beim Build aus tenants/<id>/public nach public/ gelegt werden.
export const GENERATED_PUBLIC = [
  "about.html", "assets", "blog", "blog.html", "contact.html", "faq.html",
  "favicon.ico", "icon-192.png", "icon-512.png", "impressum.html", "index.html",
  "portfolio.html", "privacy-fr.html", "privacy.html", "robots.txt",
  "services.html", "sitemap.xml", "terms-fr.html", "terms.html",
  "tiktokAbBi41uJaji6jRpToiSkanovNUPvXXwM.txt",
];

export function prepareTenant(env = process.env, cwd = process.cwd()) {
  const id = readTenantId(env);
  const src = join(cwd, "tenants", id, "public");
  if (!existsSync(src)) throw new Error(`tenants/${id}/public fehlt`);
  const dest = join(cwd, "public");
  for (const name of GENERATED_PUBLIC) rmSync(join(dest, name), { recursive: true, force: true });
  cpSync(src, dest, { recursive: true });
  const generated = join(cwd, "generated");
  mkdirSync(generated, { recursive: true });
  for (const name of ["config.json", "social.json", "reels.json"]) {
    cpSync(join(cwd, "tenants", id, name), join(generated, name));
  }
  return id;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const id = prepareTenant();
  console.log("Mandanten-Dateien nach public/ kopiert:", id);
}
