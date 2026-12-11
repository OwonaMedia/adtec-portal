// Erfundene Testdaten fuer die Testumgebung. Nie gegen Echtdaten: nur localhost-DB und ALLOW_TEST_SEED=1.
import postgres from "postgres";
import { confirmVerification, handleStop, recordRedemption, reverseRedemption, startVerification } from "../lib/codes-service";
import { hashPassword } from "../lib/crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.ALLOW_TEST_SEED !== "1" || !/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.error("Abbruch: nur mit ALLOW_TEST_SEED=1 und einer localhost-Datenbank.");
  process.exit(1);
}
const sql = postgres(url, { max: 2, onnotice: () => {} });

async function main() {

const pw = hashPassword("Test-Passwort-0123");
const users: [string, string, string][] = [
  ["owner@elcon-test.invalid", "Test Owner", "owner"],
  ["staff@elcon-test.invalid", "Test Staff", "staff"],
  ["marketer@elcon-test.invalid", "Test Marketer", "marketer"],
  ["client1@elcon-test.invalid", "Test Client Eins", "client"],
  ["client2@elcon-test.invalid", "Test Client Zwei", "client"],
];
for (const [email, name, role] of users) {
  await sql`insert into users (email, name, password_hash, role, lang) values (${email}, ${name}, ${pw}, ${role}, 'en') on conflict (email) do nothing`;
}
const c1 = (await sql`select id from users where email = 'client1@elcon-test.invalid'`)[0].id;
const c2 = (await sql`select id from users where email = 'client2@elcon-test.invalid'`)[0].id;
if (!(await sql`select 1 from client_projects where user_id = ${c1}`).length) {
  const p = await sql`insert into client_projects (user_id, name, status, progress_percent, note, contact_name, contact_phone) values (${c1}, 'Testhaus Buea', 'in_progress', 35, 'Erfundene Testdaten', 'Test Bauleiter', '+237600000900') returning id`;
  await sql`insert into client_milestones (project_id, title, due_date, done_at) values (${p[0].id}, 'Fundament', '2027-01-15', '2026-12-01'), (${p[0].id}, 'Rohbau', '2027-03-01', null)`;
  await sql`insert into client_billing (user_id, kind, number, amount_xaf, status, due_date, paid_xaf) values (${c1}, 'quote', 'A-001', 8000000, 'accepted', null, 0), (${c1}, 'invoice', 'R-001', 2000000, 'partial', '2027-01-31', 1000000)`;
  await sql`insert into client_appointments (user_id, title, starts_at, place) values (${c1}, 'Baustellenbesichtigung', '2027-01-10 09:00+01', 'Buea Testgrundstueck')`;
  await sql`insert into client_docs (user_id, kind, title, url) values (${c1}, 'contract', 'Testvertrag', 'https://example.invalid/vertrag')`;
  await sql`insert into client_projects (user_id, name) values (${c2}, 'Anderes Haus (geheim fuer Client Eins)')`;
}
const staff = (await sql`select id from users where email = 'staff@elcon-test.invalid'`)[0].id;

const camps = [
  ["Rainy Season Roofing (TEST)", "roofing-test", "ROOF", 10, 5],
  ["New Home Starter (TEST)", "starter-test", "HOME", 7.5, 3],
  ["Renovation Spring (TEST)", "renovation-test", "RENO", null, null], // Satz absichtlich offen
] as const;
for (const [name, slug, prefix, comm, disc] of camps) {
  await sql`insert into campaigns (name, slug, prefix, commission_percent, discount_percent) values (${name}, ${slug}, ${prefix}, ${comm}, ${disc}) on conflict (slug) do nothing`;
}

async function lead(i: number, slug: string): Promise<string> {
  const phone = `+23770000${String(i).padStart(4, "0")}`;
  const s = await startVerification(sql, { slug, phone, consentWhatsapp: true, consentPrivacy: true, textVersion: "draft-0.1" });
  if (!s.ok) throw new Error(`lead ${i}: ${s.error}`);
  const otp = /code: (\d{6})/.exec((await sql`select body from outbox where phone = ${phone} and kind = 'verification' order by created_at desc limit 1`)[0].body)![1];
  const c = await confirmVerification(sql, s.token, otp);
  if (!c.ok) throw new Error(`confirm ${i}`);
  return c.code;
}

const codes: string[] = [];
for (let i = 1; i <= 8; i++) codes.push(await lead(i, i <= 4 ? "roofing-test" : i <= 7 ? "starter-test" : "renovation-test"));

// 1-3 online, 4-5 lokal, 6 storniert; 7-8 offen; Nr. 8 widerruft per STOP ALL.
const sample: [number, "online" | "local", string, number][] = [
  [0, "online", "WEB-1001", 125000], [1, "online", "WEB-1002", 48000], [2, "online", "WEB-1003", 310000],
  [3, "local", "INV-2026-041", 87500], [4, "local", "INV-2026-042", 215000], [5, "local", "INV-2026-043", 56000],
];
const done: Record<string, string> = {};
for (const [idx, ch, ref, val] of sample) {
  // Gewinn als Beispiel mit 40 % des Auftragswerts angesetzt; die Provision folgt dem Gewinn, nicht dem Wert.
  const r = await recordRedemption(sql, { code: codes[idx], channel: ch, orderRef: ref, valueXaf: val, profitXaf: Math.round(val * 0.4), userId: ch === "local" ? staff : null });
  if (r.ok) done[ref] = r.redemptionId;
}
await reverseRedemption(sql, { redemptionId: done["INV-2026-043"], reason: "Testfall: falsche Rechnungsnummer", userId: staff });
await handleStop(sql, { phone: "+237700000008", scope: "all", channel: "whatsapp", messageId: "wamid.TEST-8" });
await handleStop(sql, { phone: "+237700000007", scope: "promo", channel: "email" });

console.log(await sql`select (select count(*) from campaigns) campaigns, (select count(*) from codes) codes,
  (select count(*) from redemptions) redemptions, (select count(*) from redemption_reversals) reversals, (select count(*) from consent_events) consent_events`);
}

main().then(() => sql.end()).catch((e) => { console.error(e); process.exit(1); });
