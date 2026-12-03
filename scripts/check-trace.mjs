// Nach next build: die Blog-Funktion muss die Mandantendateien im Trace haben.
import { readFileSync } from "node:fs";
import { readTenantId } from "./tenant-id.mjs";

const id = readTenantId();
const nft = JSON.parse(readFileSync(".next/server/app/api/jobs/blog/route.js.nft.json", "utf8"));
const files = nft.files;
const need = [
  `tenants/${id}/config.json`,
  `tenants/${id}/social.json`,
  `tenants/${id}/reels.json`,
  `tenants/${id}/public/index.html`,
  `tenants/${id}/public/services.html`,
  `tenants/${id}/public/about.html`,
  `tenants/${id}/public/faq.html`,
  `tenants/${id}/public/portfolio.html`,
];
const missing = need.filter((needle) => !files.some((file) => String(file).includes(needle)));
if (missing.length) {
  console.error("Blog-Trace enthält nicht:", missing.join(", "));
  process.exit(1);
}
console.log("Blog-Trace enthält die Mandantendateien:", id);
