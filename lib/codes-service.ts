import { createHash } from "node:crypto";
import type { Sql } from "postgres";
import {
  normalizePhone, OTP_MAX_ATTEMPTS, OTP_MAX_SENDS_PER_HOUR, OTP_TTL_MIN, generateOtp, generateTrackingCode,
  normalizeCode, redemptionCommission, type StopScope,
} from "./codes-core";
import { newToken } from "./crypto";

const h = (s: string) => createHash("sha256").update(s).digest("hex");
type Kind = "verification" | "tracking_code" | "redemption_notice" | "promo";

export async function audit(sql: Sql, actor: string, action: string, subject: string | null, detail: object = {}) {
  await sql`insert into code_audit (actor, action, subject, detail) values (${actor}, ${action}, ${subject}, ${sql.json(detail as never)})`;
}

// Nachrichten zur Anfrage (Zweck A): erlaubt, solange die letzte Aenderung kein "STOP ALLE" ist.
// Werbung (Zweck B): nur, wenn die letzte Aenderung ein ausdrueckliches Werbe-Opt-in ist. "STOP" sperrt Werbung, "STOP ALLE/ALL/TOUT" alles.
// Ein spaeteres Opt-in (A) hebt "STOP ALLE" auf, aber nie die Werbesperre: Werbung braucht ein neues Werbe-Opt-in.
export async function canSend(sql: Sql, phone: string, kind: Kind): Promise<boolean> {
  const r = await sql`select kind from consent_events where phone = ${phone} order by id desc limit 1`;
  if (!r.length) return false;
  if (r[0].kind === "opt_in_promo") return true;
  if (r[0].kind === "opt_in" || r[0].kind === "opt_out_promo") return kind !== "promo";
  return false;
}

export type Chan = "telegram" | "messenger";
export type Dest = { channel: Chan; id: string } | null;

async function enqueue(sql: Sql, phone: string, kind: Kind, body: string, dest: Dest = null) {
  if (!(await canSend(sql, phone, kind))) return false;
  await sql`insert into outbox (phone, kind, body, channel, chat_id)
    values (${phone}, ${kind}, ${body}, ${dest?.channel ?? "whatsapp"}, ${dest?.id ?? null})`;
  return true;
}

function destOf(l: { telegram_chat_id?: unknown; messenger_psid?: unknown }): Dest {
  if (l.telegram_chat_id) return { channel: "telegram", id: String(l.telegram_chat_id) };
  if (l.messenger_psid) return { channel: "messenger", id: String(l.messenger_psid) };
  return null;
}

export type StartResult = { ok: true; token: string } | { ok: false; error: "campaign" | "consent" | "limit" };

export async function startVerification(
  sql: Sql, a: { slug: string; phone: string; consentWhatsapp: boolean; consentPrivacy: boolean; textVersion: string },
): Promise<StartResult> {
  if (!a.consentWhatsapp || !a.consentPrivacy) return { ok: false, error: "consent" };
  const camp = await sql`select id from campaigns where slug = ${a.slug} and active`;
  if (!camp.length) return { ok: false, error: "campaign" };
  return sql.begin(async (tx) => {
    const lead = await tx`insert into leads (campaign_id, phone) values (${camp[0].id}, ${a.phone})
      on conflict (campaign_id, phone) do update set phone = excluded.phone returning id`;
    const sends = await tx`select count(*)::int as n from phone_verifications
      where lead_id = ${lead[0].id} and created_at > now() - interval '1 hour'`;
    if (sends[0].n >= OTP_MAX_SENDS_PER_HOUR) return { ok: false, error: "limit" } as const;
    await tx`insert into consent_events (phone, kind, channel, text_version, campaign_id)
      values (${a.phone}, 'opt_in', 'web', ${a.textVersion}, ${camp[0].id})`;
    const otp = generateOtp();
    const token = newToken();
    await tx`insert into phone_verifications (lead_id, session_hash, code_hash, expires_at)
      values (${lead[0].id}, ${h(token)}, ${h(`${lead[0].id}:${otp}`)}, now() + make_interval(mins => ${OTP_TTL_MIN}::int))`;
    await enqueue(tx as unknown as Sql, a.phone, "verification", `Verification code: ${otp} (valid ${OTP_TTL_MIN} min). Do not share it.`);
    await audit(tx as unknown as Sql, "system", "verification_requested", String(lead[0].id));
    return { ok: true, token } as const;
  });
}

export type ConfirmResult =
  | { ok: true; code: string; created: boolean }
  | { ok: false; error: "unknown" | "expired" | "locked" | "bad" };

export async function confirmVerification(sql: Sql, token: string, otpInput: string): Promise<ConfirmResult> {
  return sql.begin(async (tx) => {
    const v = await tx`select v.id, v.lead_id, v.code_hash, v.expires_at, v.attempts, v.used_at, l.phone, l.campaign_id
      from phone_verifications v join leads l on l.id = v.lead_id
      where v.session_hash = ${h(token)} for update of v`;
    if (!v.length || v[0].used_at) return { ok: false, error: "unknown" } as const;
    if (new Date(v[0].expires_at) < new Date()) return { ok: false, error: "expired" } as const;
    if (v[0].attempts >= OTP_MAX_ATTEMPTS) return { ok: false, error: "locked" } as const;
    if (h(`${v[0].lead_id}:${otpInput.trim()}`) !== v[0].code_hash) {
      await tx`update phone_verifications set attempts = attempts + 1 where id = ${v[0].id}`;
      return { ok: false, error: "bad" } as const;
    }
    await tx`update phone_verifications set used_at = now() where id = ${v[0].id}`;
    await tx`update leads set verified_at = coalesce(verified_at, now()) where id = ${v[0].lead_id}`;
    const issued = await issueCode(tx as unknown as Sql, v[0].campaign_id, v[0].lead_id, v[0].phone, null);
    return { ok: true, ...issued } as const;
  });
}

// Ein Code pro Nummer und Kampagne: vorhandenen Code wiederverwenden.
async function issueCode(sql: Sql, campaignId: string, leadId: string, phone: string, dest: Dest) {
  const existing = await sql`select code from codes where campaign_id = ${campaignId} and lead_id = ${leadId}`;
  if (existing.length) return { code: existing[0].code as string, created: false };
  const camp = await sql`select prefix, valid_days from campaigns where id = ${campaignId}`;
  const code = generateTrackingCode(camp[0].prefix);
  await sql`insert into codes (campaign_id, lead_id, code, expires_at)
    values (${campaignId}, ${leadId}, ${code}, now() + make_interval(days => ${camp[0].valid_days}::int))`;
  await enqueue(sql, phone, "tracking_code", `Your code: ${code} (valid ${camp[0].valid_days} days, single use).`, dest);
  await audit(sql, "system", "code_issued", code);
  return { code, created: true };
}

// ---- Messenger-Kanaele (Telegram, Facebook Messenger): Einwilligung im Web, Start im Bot/Chat, dann Telefonnummer ----

export type ChatStartResult = { ok: true; token: string } | { ok: false; error: "campaign" | "consent" };

export async function startMessaging(
  sql: Sql, a: { slug: string; channel: Chan; consentChannel: boolean; consentPromo?: boolean; consentPrivacy: boolean; textVersion: string; lang: "en" | "fr" },
): Promise<ChatStartResult> {
  if (!a.consentChannel || !a.consentPrivacy) return { ok: false, error: "consent" };
  const camp = await sql`select id from campaigns where slug = ${a.slug} and active`;
  if (!camp.length) return { ok: false, error: "campaign" };
  const token = newToken().slice(0, 32);
  await sql`insert into messaging_starts (campaign_id, channel, token_hash, text_version, lang, consent_promo, expires_at)
    values (${camp[0].id}, ${a.channel}, ${h(token)}, ${a.textVersion}, ${a.lang}, ${a.consentPromo === true}, now() + interval '30 minutes')`;
  await audit(sql, "system", `${a.channel}_start_created`, a.slug);
  return { ok: true, token };
}

export type BindResult = { ok: true; lang: "en" | "fr"; campaign: string } | { ok: false; error: "unknown" | "expired" };

export async function bindStart(sql: Sql, channel: Chan, token: string, id: string): Promise<BindResult> {
  const r = await sql`select s.id, s.lang, s.expires_at, s.used_at, s.chat_id, k.name from messaging_starts s
    join campaigns k on k.id = s.campaign_id where s.token_hash = ${h(token)} and s.channel = ${channel}`;
  if (!r.length || r[0].used_at || (r[0].chat_id !== null && r[0].chat_id !== id)) return { ok: false, error: "unknown" };
  if (new Date(r[0].expires_at) < new Date()) return { ok: false, error: "expired" };
  await sql`update messaging_starts set chat_id = ${id} where id = ${r[0].id}`;
  return { ok: true, lang: r[0].lang, campaign: r[0].name };
}

export type ContactResult =
  | { ok: true; code: string; created: boolean; lang: "en" | "fr" }
  | { ok: false; error: "no_start" | "not_own" | "phone" };

// Telegram: nur die eigene Kontakt-Freigabe zaehlt (Nutzer-ID des Kontakts = Absender).
// Messenger: die Nummer kommt aus der Schnellantwort des Nutzers; der Anbieter bestaetigt sie nicht gesondert (ungeklaert, siehe Mandanten-Dossier).
export async function completeContact(
  sql: Sql, a: { channel: Chan; id: string; phone: string; fromUserId?: string; contactUserId?: string | null },
): Promise<ContactResult> {
  if (a.channel === "telegram" && (!a.contactUserId || a.contactUserId !== a.fromUserId)) return { ok: false, error: "not_own" };
  const phone = normalizePhone(a.phone.startsWith("+") ? a.phone : `+${a.phone}`);
  if (!phone) return { ok: false, error: "phone" };
  return sql.begin(async (tx) => {
    const st = await tx`select id, campaign_id, text_version, lang, consent_promo from messaging_starts
      where channel = ${a.channel} and chat_id = ${a.id} and used_at is null and expires_at > now()
      order by consent_at desc limit 1 for update`;
    if (!st.length) return { ok: false, error: "no_start" } as const;
    const tg = a.channel === "telegram" ? a.id : null;
    const fb = a.channel === "messenger" ? a.id : null;
    const lead = await tx`insert into leads (campaign_id, phone, verified_at, telegram_chat_id, messenger_psid)
      values (${st[0].campaign_id}, ${phone}, now(), ${tg}, ${fb})
      on conflict (campaign_id, phone) do update set verified_at = coalesce(leads.verified_at, now()),
        telegram_chat_id = coalesce(excluded.telegram_chat_id, leads.telegram_chat_id),
        messenger_psid = coalesce(excluded.messenger_psid, leads.messenger_psid) returning id`;
    await tx`insert into consent_events (phone, kind, channel, text_version, campaign_id, message_id)
      values (${phone}, 'opt_in', 'web', ${st[0].text_version}, ${st[0].campaign_id}, ${a.channel + "start:" + st[0].id})`;
    if (st[0].consent_promo) await tx`insert into consent_events (phone, kind, channel, text_version, campaign_id, message_id)
      values (${phone}, 'opt_in_promo', 'web', ${st[0].text_version}, ${st[0].campaign_id}, ${a.channel + "start-promo:" + st[0].id})`;
    await tx`update messaging_starts set used_at = now() where id = ${st[0].id}`;
    const issued = await issueCode(tx as unknown as Sql, st[0].campaign_id, lead[0].id, phone, { channel: a.channel, id: a.id });
    return { ok: true, ...issued, lang: st[0].lang } as const;
  });
}

export async function phoneForChat(sql: Sql, channel: Chan, id: string): Promise<string | null> {
  const r = channel === "telegram"
    ? await sql`select phone from leads where telegram_chat_id = ${id} order by created_at desc limit 1`
    : await sql`select phone from leads where messenger_psid = ${id} order by created_at desc limit 1`;
  return r.length ? r[0].phone : null;
}

// Zustellung wartender Nachrichten. STOP gilt auch fuer bereits wartende Nachrichten (Pruefung direkt vor dem Senden).
export async function deliverQueued(sql: Sql, channel: Chan, send: (id: string, text: string) => Promise<boolean>, limit = 20): Promise<number> {
  const rows = await sql`select id, phone, kind, body, chat_id from outbox
    where status = 'queued' and channel = ${channel} order by created_at limit ${limit}`;
  let sent = 0;
  for (const r of rows) {
    if (!(await canSend(sql, r.phone, r.kind))) {
      await sql`update outbox set status = 'cancelled' where id = ${r.id} and status = 'queued'`;
      continue;
    }
    const claimed = await sql`update outbox set status = 'sent', sent_at = now() where id = ${r.id} and status = 'queued' returning id`;
    if (!claimed.length) continue;
    if (await send(String(r.chat_id), r.body)) sent++;
    else await sql`update outbox set status = 'queued', sent_at = null where id = ${r.id}`;
  }
  return sent;
}

// Doppelte Webhook-Zustellung nicht doppelt verarbeiten.
export async function firstSeen(sql: Sql, messageId: string): Promise<boolean> {
  const r = await sql`insert into processed_messages (message_id) values (${messageId}) on conflict do nothing returning message_id`;
  return r.length > 0;
}

export async function handleStop(
  sql: Sql, a: { phone: string; scope: StopScope; channel: "whatsapp" | "telegram" | "messenger" | "web" | "email" | "manual"; messageId?: string },
): Promise<{ applied: boolean; cancelled: number }> {
  return sql.begin(async (tx) => {
    if (a.messageId) {
      const fresh = await tx`insert into processed_messages (message_id) values (${a.messageId})
        on conflict do nothing returning message_id`;
      if (!fresh.length) return { applied: false, cancelled: 0 };
    }
    await tx`insert into consent_events (phone, kind, channel, message_id)
      values (${a.phone}, ${a.scope === "all" ? "opt_out_all" : "opt_out_promo"}, ${a.channel}, ${a.messageId ?? null})`;
    const cancelled = a.scope === "all"
      ? await tx`update outbox set status = 'cancelled' where phone = ${a.phone} and status = 'queued' returning id`
      : await tx`update outbox set status = 'cancelled' where phone = ${a.phone} and status = 'queued' and kind = 'promo' returning id`;
    await audit(tx as unknown as Sql, a.channel, a.scope === "all" ? "stop_all" : "stop", null, { cancelled: cancelled.length });
    return { applied: true, cancelled: cancelled.length };
  });
}

export type RedeemResult =
  | { ok: true; redemptionId: string; commissionXaf: number | null; duplicate: boolean }
  | { ok: false; error: "unknown_code" | "inactive" | "expired" | "already_redeemed" | "order_ref_used" };

// profitXaf = Gewinn der Bestellung, bei der Einloesung erfasst (Personal bzw. Bestellsystem).
// Die Provision ist commission_percent % des Gewinns, nicht des Auftragswerts. Ohne Gewinn (null)
// bleibt der Provisionsbetrag leer – die Einloesung selbst ist trotzdem gueltig (Abwaertskompatibilitaet).
export async function recordRedemption(
  sql: Sql, a: { code: string; channel: "online" | "local"; orderRef: string; valueXaf: number; profitXaf: number | null; userId: string | null },
): Promise<RedeemResult> {
  return sql.begin(async (tx) => {
    const c = await tx`select c.id, c.status, c.expires_at, l.phone, l.verified_at, l.telegram_chat_id, l.messenger_psid, k.commission_percent
      from codes c join leads l on l.id = c.lead_id join campaigns k on k.id = c.campaign_id
      where c.code = ${normalizeCode(a.code)} for update of c`;
    if (!c.length) return { ok: false, error: "unknown_code" } as const;
    const dup = await tx`select id, code_id, commission_xaf from redemptions where channel = ${a.channel} and order_ref = ${a.orderRef}`;
    if (dup.length) {
      return dup[0].code_id === c[0].id
        ? ({ ok: true, redemptionId: dup[0].id, commissionXaf: dup[0].commission_xaf === null ? null : Number(dup[0].commission_xaf), duplicate: true } as const)
        : ({ ok: false, error: "order_ref_used" } as const);
    }
    if (c[0].status !== "active" || !c[0].verified_at) return { ok: false, error: "inactive" } as const;
    if (new Date(c[0].expires_at) < new Date()) return { ok: false, error: "expired" } as const;
    const open = await tx`select 1 from redemptions r where r.code_id = ${c[0].id}
      and not exists (select 1 from redemption_reversals v where v.redemption_id = r.id)`;
    if (open.length) return { ok: false, error: "already_redeemed" } as const;
    const pct = c[0].commission_percent === null ? null : Number(c[0].commission_percent);
    const profit = a.profitXaf === null || a.profitXaf === undefined ? null : a.profitXaf;
    const comm = redemptionCommission(profit, pct);
    const r = await tx`insert into redemptions (code_id, channel, order_ref, order_value_xaf, profit_xaf, commission_percent, commission_xaf, recorded_by)
      values (${c[0].id}, ${a.channel}, ${a.orderRef}, ${a.valueXaf}, ${profit}, ${pct}, ${comm}, ${a.userId}) returning id`;
    await enqueue(tx as unknown as Sql, c[0].phone, "redemption_notice",
      `Your code was redeemed for an order of ${a.valueXaf} XAF (ref ${a.orderRef}). If this is wrong, contact [CONTACT_PLACEHOLDER].`, destOf(c[0]));
    await audit(tx as unknown as Sql, a.userId ?? "api", "redeemed", String(r[0].id), { channel: a.channel, value: a.valueXaf, profit });
    return { ok: true, redemptionId: r[0].id, commissionXaf: comm, duplicate: false } as const;
  });
}

export async function reverseRedemption(sql: Sql, a: { redemptionId: string; reason: string; userId: string }) {
  const r = await sql`insert into redemption_reversals (redemption_id, reason, reversed_by)
    values (${a.redemptionId}, ${a.reason}, ${a.userId}) on conflict do nothing returning id`;
  if (r.length) await audit(sql, a.userId, "redemption_reversed", a.redemptionId, { reason: a.reason });
  return r.length > 0;
}

export async function monthlyReport(sql: Sql, month: string) {
  return sql`select r.created_at, k.name as campaign, c.code, r.channel, r.order_ref, r.order_value_xaf, r.profit_xaf,
      k.discount_xaf, k.discount_percent,
      r.commission_percent, r.commission_xaf, v.reason as reversal_reason, v.created_at as reversed_at
    from redemptions r
    join codes c on c.id = r.code_id join campaigns k on k.id = c.campaign_id
    left join redemption_reversals v on v.redemption_id = r.id
    where to_char(r.created_at at time zone 'Africa/Douala', 'YYYY-MM') = ${month}
    order by r.created_at`;
}

// Hat der Chat "STOP ALLE" gesendet? Dann bekommt er nichts mehr.
export async function chatStopped(sql: Sql, channel: Chan, id: string): Promise<boolean> {
  const r = await sql`select e.kind from leads l join lateral (select kind from consent_events where phone = l.phone order by id desc limit 1) e on true
    where (${channel} = 'telegram' and l.telegram_chat_id::text = ${id}) or (${channel} = 'messenger' and l.messenger_psid = ${id}) limit 1`;
  return r.length > 0 && r[0].kind === "opt_out_all";
}

// Antworten des Personals zustellen. Pruefung direkt vor dem Senden; bei STOP ALLE wird nicht gesendet ("blocked").
export async function deliverAnswers(sql: Sql, send: (channel: Chan, id: string, text: string) => Promise<boolean>, limit = 20): Promise<{ sent: number; blocked: number }> {
  const rows = await sql`select id, channel, chat_id, answer from handoffs where answer is not null and delivery is null order by answered_at limit ${limit}`;
  let sent = 0, blocked = 0;
  for (const r of rows) {
    if (await chatStopped(sql, r.channel, r.chat_id)) { await sql`update handoffs set delivery = 'blocked' where id = ${r.id} and delivery is null`; blocked++; continue; }
    const claimed = await sql`update handoffs set delivery = 'sent' where id = ${r.id} and delivery is null returning id`;
    if (!claimed.length) continue;
    if (await send(r.channel, r.chat_id, r.answer)) sent++;
    else await sql`update handoffs set delivery = null where id = ${r.id}`;
  }
  return { sent, blocked };
}
