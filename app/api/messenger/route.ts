import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { guessLang } from "@/lib/assistant-core";
import { normalizePhone, parseStop } from "@/lib/codes-core";
import { bindStart, completeContact, deliverQueued, firstSeen, handleStop, phoneForChat } from "@/lib/codes-service";
import { reply } from "@/lib/assistant";
import { sendText } from "@/lib/messaging";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = process.env.MESSENGER_VERIFY_TOKEN;
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) return new Response(q.get("hub.challenge") ?? "");
  return new Response("Forbidden", { status: 403 });
}

function validSignature(raw: string, header: string | null): boolean {
  const secret = process.env.MESSENGER_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

type Ev = {
  sender?: { id?: string }; timestamp?: number;
  message?: { mid?: string; text?: string; is_echo?: boolean };
  referral?: { ref?: string }; postback?: { mid?: string; referral?: { ref?: string } };
};

const T = {
  ask: "To get your code, tap the button to share your phone number. / Pour recevoir votre code, touchez le bouton pour partager votre numéro.",
  bad: "This link is not valid or has expired. Please start again on the website. / Ce lien n'est pas valide ou a expiré.",
  stopped: "Done. You will not receive further promotions. / C'est fait. Plus de promotions.",
  stoppedAll: "Done. You will not receive any further messages. / C'est fait. Plus aucun message.",
  fail: "Sorry, this did not work. Please start again on the website. / Désolé, recommencez sur le site.",
};

export async function POST(req: Request) {
  if (!process.env.MESSENGER_APP_SECRET) return new Response("Not configured", { status: 503 });
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Invalid signature", { status: 401 });
  let body: { object?: string; entry?: { messaging?: Ev[] }[] };
  try { body = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }
  if (body.object !== "page") return new Response("ok");
  const sql = db();
  for (const e of body.entry ?? []) for (const ev of e.messaging ?? []) {
    const id = ev.sender?.id;
    if (!id || ev.message?.is_echo) continue;
    const ref = ev.referral?.ref ?? ev.postback?.referral?.ref;
    const eventId = ev.message?.mid ?? ev.postback?.mid ?? `fbref:${id}:${ev.timestamp ?? ""}:${ref ?? ""}`;
    if (!(await firstSeen(sql, `fb:${eventId}`))) continue;
    if (ref) {
      const b = await bindStart(sql, "messenger", ref, id);
      if (b.ok) await sendText("messenger", id, T.ask, { requestPhone: true });
      else await sendText("messenger", id, T.bad);
      continue;
    }
    const text = (ev.message?.text ?? "").trim();
    if (!text) continue;
    const scope = parseStop(text);
    if (scope) {
      const phone = await phoneForChat(sql, "messenger", id);
      if (phone) {
        await handleStop(sql, { phone, scope, channel: "messenger", messageId: `fbstop:${eventId}` });
        await sendText("messenger", id, scope === "all" ? T.stoppedAll : T.stopped);
      }
      continue;
    }
    // Antwort auf die Telefonnummer-Schnellantwort
    if (normalizePhone(text.startsWith("+") ? text : `+${text}`)) {
      const r = await completeContact(sql, { channel: "messenger", id, phone: text });
      if (r.ok) { await deliverQueued(sql, "messenger", (c, t) => sendText("messenger", c, t)); continue; }
      if (r.error !== "no_start") { await sendText("messenger", id, T.fail); continue; }
    }
    const answer = await reply(sql, { channel: "messenger", id, text, lang: guessLang(text) });
    if (answer) await sendText("messenger", id, answer);
  }
  return new Response("ok");
}
