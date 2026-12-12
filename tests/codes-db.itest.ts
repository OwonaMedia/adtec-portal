// Integrationstest gegen eine echte Postgres-DB (Testumgebung, erfundene Daten).
// Start: DATABASE_URL=postgres://... npm run test:db
import test from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { readdirSync, readFileSync } from "node:fs";
import {
  bindStart, completeContact, confirmVerification, deliverQueued, handleStop, startMessaging, monthlyReport, recordRedemption, reverseRedemption, startVerification, canSend,
} from "../lib/codes-service";
import { createLinkCode, link, reply } from "../lib/assistant";

const url = process.env.DATABASE_URL;
const skip = !url;
const sql = postgres(url ?? "postgres://x", { max: 2, connect_timeout: 10, onnotice: () => {} });
const PHONE = "+237600000001";
let n = 0;

async function otpFor(phone: string): Promise<string> {
  const r = await sql`select body from outbox where phone = ${phone} and kind = 'verification' order by created_at desc limit 1`;
  return /code: (\d{6})/.exec(r[0].body)![1];
}
async function newLead(phone: string, slug = "test") {
  const s = await startVerification(sql, { slug, phone, consentWhatsapp: true, consentPrivacy: true, textVersion: "t1" });
  assert.ok(s.ok);
  const c = await confirmVerification(sql, s.token, await otpFor(phone));
  assert.ok(c.ok);
  return c.code;
}

test.before(async () => {
  if (skip) return;
  await sql`drop schema public cascade`; await sql`create schema public`;
  for (const f of readdirSync("migrations").sort()) await sql.unsafe(readFileSync(`migrations/${f}`, "utf8"));
  await sql`insert into campaigns (name, slug, prefix, commission_percent, discount_xaf) values ('Test', 'test', 'TST', 10, 5000)`;
  await sql`insert into campaigns (name, slug, prefix) values ('Ohne Satz', 'nosatz', 'NOS')`;
  await sql`insert into campaigns (name, slug, prefix, commission_percent, discount_xaf) values ('Snapshot', 'snap', 'SNP', 30, 5000)`;
});
test.after(async () => { await sql.end(); });

test("Ohne Einwilligung kein Lead und kein Code", { skip }, async () => {
  const r = await startVerification(sql, { slug: "test", phone: "+237600000099", consentWhatsapp: true, consentPrivacy: false, textVersion: "t1" });
  assert.deepEqual(r, { ok: false, error: "consent" });
  assert.equal((await sql`select count(*)::int n from leads where phone = '+237600000099'`)[0].n, 0);
});

test("Code erst nach Nummernbestaetigung; falscher Code erzeugt keinen Code", { skip }, async () => {
  const s = await startVerification(sql, { slug: "test", phone: PHONE, consentWhatsapp: true, consentPrivacy: true, textVersion: "t1" });
  assert.ok(s.ok);
  assert.equal((await sql`select count(*)::int n from codes`)[0].n, 0);
  const bad = await confirmVerification(sql, s.token, "000000" === await otpFor(PHONE) ? "111111" : "000000");
  assert.deepEqual(bad, { ok: false, error: "bad" });
  assert.equal((await sql`select count(*)::int n from codes`)[0].n, 0);
  const ok = await confirmVerification(sql, s.token, await otpFor(PHONE));
  assert.ok(ok.ok && ok.created && ok.code.startsWith("TST-"));
  const again = await confirmVerification(sql, s.token, await otpFor(PHONE));
  assert.deepEqual(again, { ok: false, error: "unknown" }, "Bestaetigungscode ist nur einmal nutzbar");
});

test("Ein Code pro Nummer und Kampagne", { skip }, async () => {
  const c1 = (await sql`select code from codes`)[0].code;
  const c2 = await newLead(PHONE);
  assert.equal(c2, c1);
  assert.equal((await sql`select count(*)::int n from codes`)[0].n, 1);
});

test("Versand ist begrenzt (3 pro Stunde)", { skip }, async () => {
  const p = "+237600000002";
  const res = [];
  for (let i = 0; i < 4; i++) res.push(await startVerification(sql, { slug: "test", phone: p, consentWhatsapp: true, consentPrivacy: true, textVersion: "t1" }));
  assert.deepEqual(res.map((r) => r.ok), [true, true, true, false]);
});

test("Fehlversuche begrenzt (5), danach gesperrt auch mit richtigem Code", { skip }, async () => {
  const p = "+237600000003";
  const s = await startVerification(sql, { slug: "test", phone: p, consentWhatsapp: true, consentPrivacy: true, textVersion: "t1" });
  assert.ok(s.ok);
  const otp = await otpFor(p);
  const wrong = otp === "123456" ? "654321" : "123456";
  for (let i = 0; i < 5; i++) assert.equal((await confirmVerification(sql, s.token, wrong) as { error: string }).error, "bad");
  assert.deepEqual(await confirmVerification(sql, s.token, otp), { ok: false, error: "locked" });
});

test("Abgelaufener Bestaetigungscode wird abgelehnt", { skip }, async () => {
  const p = "+237600000004";
  const s = await startVerification(sql, { slug: "test", phone: p, consentWhatsapp: true, consentPrivacy: true, textVersion: "t1" });
  assert.ok(s.ok);
  await sql`update phone_verifications set expires_at = now() - interval '1 minute' where lead_id = (select id from leads where phone = ${p})`;
  assert.deepEqual(await confirmVerification(sql, s.token, await otpFor(p)), { ok: false, error: "expired" });
});

test("Einloesung: einmalig, idempotent, Provision vom Gewinn, Storno erlaubt neue Einloesung", { skip }, async () => {
  const code = (await sql`select code from codes where code like 'TST-%' limit 1`)[0].code;
  // Auftragswert 50 000, Gewinn 20 000, Satz 10 % -> Provision 2 000 (vom Gewinn, nicht vom Auftragswert).
  const r1 = await recordRedemption(sql, { code: code.toLowerCase(), channel: "online", orderRef: "ORD-1", valueXaf: 50000, profitXaf: 20000, userId: null });
  assert.ok(r1.ok && r1.commissionXaf === 2000 && !r1.duplicate);
  const stored = await sql`select profit_xaf, commission_percent, commission_xaf from redemptions where id = ${r1.redemptionId}`;
  assert.equal(Number(stored[0].profit_xaf), 20000);
  assert.equal(Number(stored[0].commission_percent), 10);
  assert.equal(Number(stored[0].commission_xaf), 2000);
  const dup = await recordRedemption(sql, { code, channel: "online", orderRef: "ORD-1", valueXaf: 50000, profitXaf: 20000, userId: null });
  assert.ok(dup.ok && dup.duplicate, "gleiche Bestellung wird nicht doppelt gebucht");
  assert.equal((await sql`select count(*)::int n from redemptions`)[0].n, 1);
  assert.deepEqual(await recordRedemption(sql, { code, channel: "local", orderRef: "ORD-2", valueXaf: 1000, profitXaf: 500, userId: null }), { ok: false, error: "already_redeemed" });
  assert.ok(await reverseRedemption(sql, { redemptionId: r1.redemptionId, reason: "Fehlbuchung", userId: (await mkUser()) }));
  const r3 = await recordRedemption(sql, { code, channel: "local", orderRef: "ORD-3", valueXaf: 20000, profitXaf: 5000, userId: null });
  assert.ok(r3.ok && r3.commissionXaf === 500);
});

test("Ohne Gewinn bleibt der Provisionsbetrag leer (API ohne profit_xaf bleibt gueltig)", { skip }, async () => {
  const code = await newLead("+237600000010");
  const r = await recordRedemption(sql, { code, channel: "online", orderRef: "NP-1", valueXaf: 80000, profitXaf: null, userId: null });
  assert.ok(r.ok && r.commissionXaf === null);
  const stored = await sql`select profit_xaf, commission_xaf from redemptions where id = ${r.redemptionId}`;
  assert.equal(stored[0].profit_xaf, null);
  assert.equal(stored[0].commission_xaf, null);
});

test("Snapshot: spaetere Satz- und Rabattaenderung an der Kampagne laesst alte Einloesungen unveraendert", { skip }, async () => {
  const code = await newLead("+237600000011", "snap");
  const r = await recordRedemption(sql, { code, channel: "local", orderRef: "SNAP-1", valueXaf: 100000, profitXaf: 40000, userId: null });
  assert.ok(r.ok && r.commissionXaf === 12000, "30 % von 40 000 Gewinn");
  await sql`update campaigns set commission_percent = 50, discount_xaf = 9000 where slug = 'snap'`;
  const stored = await sql`select profit_xaf, commission_percent, commission_xaf from redemptions where id = ${r.redemptionId}`;
  assert.equal(Number(stored[0].profit_xaf), 40000);
  assert.equal(Number(stored[0].commission_percent), 30, "Satz-Snapshot bleibt 30 %");
  assert.equal(Number(stored[0].commission_xaf), 12000, "Betrag-Snapshot bleibt 12 000");
});

test("Ohne festgelegten Provisionssatz bleibt der Betrag leer", { skip }, async () => {
  const code = await newLead("+237600000005", "nosatz");
  const r = await recordRedemption(sql, { code, channel: "local", orderRef: "N-1", valueXaf: 10000, profitXaf: 4000, userId: null });
  assert.ok(r.ok && r.commissionXaf === null);
});

test("Abgelaufener Tracking-Code kann nicht eingeloest werden", { skip }, async () => {
  const code = await newLead("+237600000006");
  await sql`update codes set expires_at = now() - interval '1 day' where code = ${code}`;
  assert.deepEqual(await recordRedemption(sql, { code, channel: "local", orderRef: "E-1", valueXaf: 1000, profitXaf: null, userId: null }), { ok: false, error: "expired" });
});

test("STOP: Werbung vs. alles, sofort, inkl. wartender Nachrichten, ohne Doppelverarbeitung", { skip }, async () => {
  const p = "+237600000007";
  await newLead(p);
  await sql`insert into outbox (phone, kind, body) values (${p}, 'promo', 'Angebot')`;
  const a = await handleStop(sql, { phone: p, scope: "promo", channel: "whatsapp", messageId: "wamid.A" });
  assert.deepEqual(a, { applied: true, cancelled: 1 });
  assert.equal(await canSend(sql, p, "promo"), false);
  assert.equal(await canSend(sql, p, "tracking_code"), true);
  assert.deepEqual(await handleStop(sql, { phone: p, scope: "promo", channel: "whatsapp", messageId: "wamid.A" }), { applied: false, cancelled: 0 });
  await sql`insert into outbox (phone, kind, body) values (${p}, 'tracking_code', 'wartend')`;
  const all = await handleStop(sql, { phone: p, scope: "all", channel: "email" });
  assert.equal(all.cancelled, 3, "Bestaetigungs-, Tracking- und wartende Nachricht");
  assert.equal(await canSend(sql, p, "tracking_code"), false);
  assert.equal((await sql`select count(*)::int n from outbox where phone = ${p} and status = 'queued'`)[0].n, 0);
  await startVerification(sql, { slug: "test", phone: p, consentWhatsapp: true, consentPrivacy: true, textVersion: "t2" });
  assert.equal(await canSend(sql, p, "tracking_code"), true, "neues Opt-in hebt STOP ALLE auf");
  assert.equal(await canSend(sql, p, "promo"), false, "Werbung braucht ein eigenes Opt-in");
});

test("Nachweis-Tabellen sind nur anhaengend", { skip }, async () => {
  for (const q of [
    () => sql`update redemptions set order_value_xaf = 1`,
    () => sql`delete from redemptions`,
    () => sql`update code_audit set action = 'x'`,
    () => sql`delete from consent_events`,
    () => sql`update redemption_reversals set reason = 'xxx'`,
  ]) await assert.rejects(q, /nur anhaengend/);
});

test("Monatsbericht enthaelt Einloesungen samt Storno, Gewinn und Rabatt", { skip }, async () => {
  const month = (await sql`select to_char(now() at time zone 'Africa/Douala', 'YYYY-MM') m`)[0].m;
  const rows = await monthlyReport(sql, month);
  assert.ok(rows.length >= 3);
  assert.ok(rows.some((r) => r.reversal_reason === "Fehlbuchung"));
  const ord1 = rows.find((r) => r.order_ref === "ORD-1");
  assert.ok(ord1, "ORD-1 steht im Bericht");
  assert.equal(Number(ord1.profit_xaf), 20000, "Bericht weist den Gewinn der Einloesung aus");
  assert.equal(Number(ord1.discount_xaf), 5000, "Bericht weist den Festbetrag-Rabatt der Kampagne aus");
});

async function mkUser(): Promise<string> {
  n++;
  return (await sql`insert into users (email, name, password_hash, role) values (${`u${n}@test.invalid`}, 'T', 'x', 'owner') returning id`)[0].id;
}

async function chatStart(channel: "telegram" | "messenger", id: string, phone: string, own = true) {
  const st = await startMessaging(sql, { slug: "test", channel, consentChannel: true, consentPrivacy: true, textVersion: "t2", lang: "en" });
  assert.ok(st.ok);
  assert.deepEqual((await bindStart(sql, channel, st.token, id)).ok, true);
  return completeContact(sql, { channel, id, phone, fromUserId: "1", contactUserId: own ? "1" : "2" });
}

test("Telegram: ohne Einwilligung kein Start; fremder Kontakt wird abgelehnt; Code kommt per Telegram", { skip }, async () => {
  const no = await startMessaging(sql, { slug: "test", channel: "telegram", consentChannel: false, consentPrivacy: true, textVersion: "t2", lang: "en" });
  assert.deepEqual(no, { ok: false, error: "consent" });
  const foreign = await chatStart("telegram", "5001", "+237600000201", false);
  assert.deepEqual(foreign, { ok: false, error: "not_own" });
  assert.equal((await sql`select count(*)::int n from leads where phone = '+237600000201'`)[0].n, 0);
  const ok = await chatStart("telegram", "5002", "+237600000202");
  assert.ok(ok.ok);
  const o = await sql`select channel, chat_id, body from outbox where phone = '+237600000202' and kind = 'tracking_code'`;
  assert.equal(o.length, 1);
  assert.equal(o[0].channel, "telegram");
  assert.equal(o[0].chat_id, "5002");
});

test("Start-Token ist einmalig und an einen Chat gebunden", { skip }, async () => {
  const st = await startMessaging(sql, { slug: "test", channel: "messenger", consentChannel: true, consentPrivacy: true, textVersion: "t2", lang: "en" });
  assert.ok(st.ok);
  assert.ok((await bindStart(sql, "messenger", st.token, "7001")).ok);
  assert.equal((await bindStart(sql, "messenger", st.token, "7002")).ok, false);
  assert.equal((await bindStart(sql, "telegram", st.token, "7001")).ok, false);
});

test("Messenger: Code per Messenger; STOP ALL storniert wartende Nachricht vor der Zustellung", { skip }, async () => {
  const ok = await chatStart("messenger", "7003", "+237600000203");
  assert.ok(ok.ok);
  const sent: string[] = [];
  await handleStop(sql, { phone: "+237600000203", scope: "all", channel: "messenger", messageId: "fbstop:t1" });
  assert.equal(await deliverQueued(sql, "messenger", async (id, t) => { sent.push(id + t); return true; }), 0);
  assert.equal(sent.length, 0);
  assert.equal((await sql`select count(*)::int n from outbox where phone = '+237600000203' and status = 'cancelled'`)[0].n >= 1, true);
});

test("Zustellung markiert gesendet und sendet nicht doppelt", { skip }, async () => {
  const ok = await chatStart("telegram", "5004", "+237600000204");
  assert.ok(ok.ok);
  const sent: string[] = [];
  const send = async (id: string) => { sent.push(id); return true; };
  assert.ok((await deliverQueued(sql, "telegram", send)) >= 1);
  assert.ok(sent.includes("5004"));
  assert.equal(await deliverQueued(sql, "telegram", send), 0);
});

async function mkChatUser(role: string, email: string) {
  const r = await sql`insert into users (email, name, password_hash, role) values (${email}, 'Test', 'x', ${role}) returning id, customer_no`;
  return { id: r[0].id as string, no: r[0].customer_no as string };
}

test("Assistent: Wissensbasis antwortet, Unbekanntes nur nach Bestaetigung an Mitarbeiter", { skip }, async () => {
  await sql`insert into knowledge (kind, lang, title, keywords, body) values ('service', 'en', 'Roofing', 'roof roofing tiles', 'We install roofs in Buea.')`;
  const a = await reply(sql, { channel: "telegram", id: "9001", text: "Do you do roofing?", lang: "en" });
  assert.match(a!, /We install roofs/);
  const q = await reply(sql, { channel: "telegram", id: "9001", text: "Do you sell volcanoes on Mars?", lang: "en" });
  assert.match(q!, /forward/);
  assert.equal((await sql`select count(*)::int n from handoffs`)[0].n, 0);
  assert.match((await reply(sql, { channel: "telegram", id: "9001", text: "yes", lang: "en" }))!, /forwarded/);
  assert.equal((await sql`select count(*)::int n from handoffs`)[0].n, 1);
  await reply(sql, { channel: "telegram", id: "9001", text: "Another strange question", lang: "en" });
  await reply(sql, { channel: "telegram", id: "9001", text: "no", lang: "en" });
  assert.equal((await sql`select count(*)::int n from handoffs`)[0].n, 1);
});

test("Assistent: Kundendaten nur nach Legitimation, Code einmalig, Sperre nach Fehlversuchen", { skip }, async () => {
  const u = await mkChatUser("owner", "a@x.invalid");
  await sql`insert into tasks (title, status) values ('Pour foundation', 'open')`;
  assert.match((await reply(sql, { channel: "telegram", id: "9101", text: "status", lang: "en" }))!, /link first/i);
  assert.match((await reply(sql, { channel: "telegram", id: "9101", text: "tasks", lang: "en" }))!, /link/i);
  const c = (await createLinkCode(sql, u.id))!;
  assert.match(u.no, /^ADT-\d{6}$/);
  const wrong = c.code === "00000000" ? "11111111" : "00000000";
  assert.deepEqual(await link(sql, "telegram", "9101", u.no, wrong), { ok: false, error: "fail" });
  assert.deepEqual(await link(sql, "telegram", "9101", "ADT-999999", c.code), { ok: false, error: "fail" });
  assert.deepEqual(await link(sql, "telegram", "9101", u.no, c.code), { ok: true });
  assert.match((await reply(sql, { channel: "telegram", id: "9101", text: "tasks", lang: "en" }))!, /Pour foundation/);
  assert.deepEqual(await link(sql, "telegram", "9102", u.no, c.code), { ok: false, error: "fail" }); // einmalig
  await reply(sql, { channel: "telegram", id: "9101", text: "logout", lang: "en" });
  assert.match((await reply(sql, { channel: "telegram", id: "9101", text: "status", lang: "en" }))!, /link first/i);
});

test("Assistent: Sperre nach 5 Fehlversuchen je Chat, auch mit richtigem Code", { skip }, async () => {
  const u = await mkChatUser("owner", "b@x.invalid");
  const c = (await createLinkCode(sql, u.id))!;
  for (let i = 0; i < 5; i++) await link(sql, "messenger", "9201", u.no, "12345678".replace("5", String(i)) === c.code ? "87654321" : "12345678");
  assert.deepEqual(await link(sql, "messenger", "9201", u.no, c.code), { ok: false, error: "locked" });
});

test("Assistent: Rolle begrenzt Antworten wie im Dashboard (Mitarbeiter ohne Aufgaben-Zugriff)", { skip }, async () => {
  const u = await mkChatUser("staff", "c@x.invalid");
  const c = (await createLinkCode(sql, u.id))!;
  assert.deepEqual(await link(sql, "telegram", "9301", u.no, c.code), { ok: true });
  assert.match((await reply(sql, { channel: "telegram", id: "9301", text: "tasks", lang: "en" }))!, /no access/i);
});

test("Assistent: nach STOP ALL keine Antwort mehr", { skip }, async () => {
  assert.ok((await chatStart("telegram", "9401", "+237600000205")).ok);
  await handleStop(sql, { phone: "+237600000205", scope: "all", channel: "telegram", messageId: "tgstop:t9" });
  assert.equal(await reply(sql, { channel: "telegram", id: "9401", text: "Do you do roofing?", lang: "en" }), null);
});

async function linked(role: string, email: string, chat: string) {
  const u = await mkChatUser(role, email);
  const c = (await createLinkCode(sql, u.id))!;
  assert.deepEqual(await link(sql, "telegram", chat, u.no, c.code), { ok: true });
  return u;
}

test("Kundendaten: Chat zeigt nur eigene Daten, nie die eines anderen Kunden", { skip }, async () => {
  const a = await linked("client", "ca@x.invalid", "9501");
  const b = await linked("client", "cb@x.invalid", "9502");
  const p = await sql`insert into client_projects (user_id, name, status, progress_percent) values (${a.id}, 'Haus A', 'in_progress', 40) returning id`;
  await sql`insert into client_milestones (project_id, title) values (${p[0].id}, 'Fundament')`;
  await sql`insert into client_projects (user_id, name) values (${b.id}, 'Haus B geheim')`;
  await sql`insert into client_billing (user_id, kind, number, amount_xaf, status, paid_xaf) values (${a.id}, 'invoice', 'R-1', 500000, 'partial', 200000)`;
  await sql`insert into client_billing (user_id, kind, number, amount_xaf, status) values (${b.id}, 'invoice', 'R-B', 999, 'open')`;
  await sql`insert into client_docs (user_id, kind, title, url) values (${b.id}, 'contract', 'Vertrag B', 'https://example.invalid/b')`;
  const pa = (await reply(sql, { channel: "telegram", id: "9501", text: "project", lang: "en" }))!;
  assert.match(pa, /Haus A/); assert.match(pa, /Fundament/); assert.doesNotMatch(pa, /Haus B/);
  const ia = (await reply(sql, { channel: "telegram", id: "9501", text: "invoices", lang: "en" }))!;
  assert.match(ia, /R-1/); assert.match(ia, /200,000 XAF/); assert.doesNotMatch(ia, /R-B/);
  assert.match((await reply(sql, { channel: "telegram", id: "9501", text: "documents", lang: "en" }))!, /Nothing on file/);
  assert.match((await reply(sql, { channel: "telegram", id: "9502", text: "documents", lang: "en" }))!, /Vertrag B/);
});

test("Kundendaten: ohne Legitimation und fuer Nicht-Kunden keine Daten", { skip }, async () => {
  assert.match((await reply(sql, { channel: "telegram", id: "9601", text: "invoices", lang: "en" }))!, /link first/i);
  await linked("owner", "own@x.invalid", "9602");
  assert.match((await reply(sql, { channel: "telegram", id: "9602", text: "invoices", lang: "en" }))!, /client accounts/);
});

test("Kundencode: nur ueber die vom Personal hinterlegte Nummer", { skip }, async () => {
  const u = await linked("client", "cc@x.invalid", "9701");
  assert.match((await reply(sql, { channel: "telegram", id: "9701", text: "code", lang: "en" }))!, /No phone number/);
  const code = await newLead("+237600000301");
  await sql`update users set phone = '+237600000301' where id = ${u.id}`;
  assert.match((await reply(sql, { channel: "telegram", id: "9701", text: "code", lang: "en" }))!, new RegExp(code));
  const other = await linked("client", "cd@x.invalid", "9702");
  await sql`update users set phone = '+237600000302' where id = ${other.id}`;
  assert.doesNotMatch((await reply(sql, { channel: "telegram", id: "9702", text: "code", lang: "en" }))!, new RegExp(code));
});

test("Baugenehmigung: Chat zeigt nur den eigenen Stand, Frist ab Einreichung", { skip }, async () => {
  const a = await linked("client", "pa@x.invalid", "9801");
  const b = await linked("client", "pb@x.invalid", "9802");
  await sql`insert into client_permits (user_id, responsible, status, submitted_on, receipt_ref) values (${a.id}, 'el', 'in_review', '2026-01-10', 'REC-A')`;
  await sql`insert into client_permit_items (user_id, item, state) values (${a.id}, 'urban_cert', 'ready')`;
  await sql`insert into client_permits (user_id, status, receipt_ref) values (${b.id}, 'preparing', 'REC-B')`;
  const t = (await reply(sql, { channel: "telegram", id: "9801", text: "permit", lang: "en" }))!;
  assert.match(t, /in review/); assert.match(t, /REC-A/); assert.match(t, /2026-02-24/); assert.match(t, /certificate of urban planning: ready/);
  assert.match(t, /not legal advice/); assert.doesNotMatch(t, /REC-B/);
  assert.match((await reply(sql, { channel: "telegram", id: "9802", text: "permis", lang: "fr" }))!, /REC-B/);
  assert.match((await reply(sql, { channel: "telegram", id: "9899", text: "permit", lang: "en" }))!, /link first/i);
});

test("Einwilligung: Werbung nur mit eigenem Opt-in, STOP sperrt sie, neues A-Opt-in schaltet sie nicht frei", { skip }, async () => {
  const phone = "+237600000401";
  const ev = (kind: string) => sql`insert into consent_events (phone, kind, channel, text_version) values (${phone}, ${kind}, 'web', 'draft-0.3')`;
  assert.equal(await canSend(sql, phone, "tracking_code"), false);
  await ev("opt_in");
  assert.equal(await canSend(sql, phone, "tracking_code"), true);
  assert.equal(await canSend(sql, phone, "promo"), false);
  await ev("opt_in_promo");
  assert.equal(await canSend(sql, phone, "promo"), true);
  await ev("opt_out_promo");
  assert.equal(await canSend(sql, phone, "promo"), false);
  assert.equal(await canSend(sql, phone, "tracking_code"), true);
  await ev("opt_out_all");
  assert.equal(await canSend(sql, phone, "tracking_code"), false);
  await ev("opt_in");
  assert.equal(await canSend(sql, phone, "promo"), false);
});

test("Foto-/Namens-Einwilligung: anhaengend, Widerruf als neue Zeile", { skip }, async () => {
  const c = await linked("client", "mc@x.invalid", "9901");
  const s = await linked("staff", "ms@x.invalid", "9902");
  await sql`insert into media_consents (user_id, purpose, action, scope, text_version, evidence_ref, recorded_by) values (${c.id}, 'photo', 'given', 'Haus A', 'v1', 'EV-1', ${s.id})`;
  await assert.rejects(sql`update media_consents set action = 'withdrawn' where user_id = ${c.id}`);
  await assert.rejects(sql`delete from media_consents where user_id = ${c.id}`);
  await assert.rejects(sql`insert into media_consents (user_id, purpose, action, scope, text_version, evidence_ref, recorded_by) values (${c.id}, 'photo', 'given', 'x', 'v1', '', ${s.id})`);
  await sql`insert into media_consents (user_id, purpose, action, scope, text_version, evidence_ref, recorded_by) values (${c.id}, 'photo', 'withdrawn', 'Haus A', 'v1', 'EV-2', ${s.id})`;
  const cur = await sql`select distinct on (purpose, scope) action from media_consents where user_id = ${c.id} order by purpose, scope, id desc`;
  assert.equal(cur[0].action, "withdrawn");
});

test("Antwort des Personals: wird zugestellt, nicht nach STOP ALLE, nie doppelt", { skip }, async () => {
  const { deliverAnswers } = await import("../lib/codes-service");
  const sent: string[] = [];
  const send = async (_c: string, id: string, t: string) => { sent.push(`${id}:${t}`); return true; };
  await sql`insert into handoffs (channel, chat_id, question, status, answer, answered_at) values ('telegram', '9950', 'q', 'closed', 'Antwort A', now())`;
  assert.deepEqual(await deliverAnswers(sql, send), { sent: 1, blocked: 0 });
  assert.deepEqual(await deliverAnswers(sql, send), { sent: 0, blocked: 0 });
  const l = await sql`insert into leads (campaign_id, phone, verified_at, telegram_chat_id) select id, '+237600000501', now(), 9951 from campaigns limit 1 returning id`;
  assert.equal(l.length, 1);
  await sql`insert into consent_events (phone, kind, channel) values ('+237600000501', 'opt_out_all', 'web')`;
  await sql`insert into handoffs (channel, chat_id, question, status, answer, answered_at) values ('telegram', '9951', 'q', 'closed', 'Antwort B', now())`;
  assert.deepEqual(await deliverAnswers(sql, send), { sent: 0, blocked: 1 });
  assert.deepEqual(sent, ["9950:Antwort A"]);
});

