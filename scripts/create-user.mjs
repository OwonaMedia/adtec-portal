// Legt ein Konto an. Aufruf: DATABASE_URL=... USER_EMAIL=... USER_NAME=... [USER_ROLE=staff] [USER_PASSWORD=...] node scripts/create-user.mjs
// Ohne USER_PASSWORD wird ein zufaelliges Passwort erzeugt und einmalig ausgegeben (danach unter /account aendern).
import postgres from "postgres";
import { randomBytes, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { postgresOptions } from "./pg-options.mjs";

const { DATABASE_URL, USER_EMAIL, USER_NAME, USER_ROLE = "staff", USER_PASSWORD } = process.env;
if (!DATABASE_URL || !USER_EMAIL || !USER_NAME) { console.error("DATABASE_URL, USER_EMAIL und USER_NAME setzen."); process.exit(1); }
const password = USER_PASSWORD || randomBytes(12).toString("base64url");
if (password.length < 12) { console.error("Passwort mindestens 12 Zeichen."); process.exit(1); }
const salt = randomBytes(16);
const hash = `s1$${salt.toString("hex")}$${scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex")}`;
const tenantId = (process.env.TENANT_ID ?? "").trim();
let prefix = "ADT";
if (tenantId && /^[a-z][a-z0-9-]{0,40}$/.test(tenantId)) {
  const cfg = JSON.parse(readFileSync(new URL(`../tenants/${tenantId}/config.json`, import.meta.url), "utf8"));
  if (typeof cfg.customerNoPrefix === "string" && /^[A-Z0-9]{2,8}$/.test(cfg.customerNoPrefix)) prefix = cfg.customerNoPrefix;
}
const sql = postgres(DATABASE_URL, postgresOptions(DATABASE_URL, { max: 1, onnotice: () => {} }));
const seq = await sql`select nextval('customer_no_seq')::int as n`;
const customerNo = `${prefix}-${String(seq[0].n).padStart(6, "0")}`;
const r = await sql`insert into users (email, name, password_hash, role, lang, customer_no) values (${USER_EMAIL.toLowerCase()}, ${USER_NAME}, ${hash}, ${USER_ROLE}, 'en', ${customerNo}) on conflict (email) do nothing returning id`;
await sql.end();
if (!r.length) { console.error("Konto existiert bereits."); process.exit(1); }
console.log(`Konto angelegt: ${USER_EMAIL} (${USER_ROLE})` + (USER_PASSWORD ? "" : `\nEinmal-Passwort: ${password}`));
