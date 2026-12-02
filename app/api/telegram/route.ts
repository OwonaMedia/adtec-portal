import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { parseStop } from "@/lib/codes-core";
import { bindStart, completeContact, deliverQueued, firstSeen, handleStop, phoneForChat } from "@/lib/codes-service";
import { reply } from "@/lib/assistant";
import { sendText } from "@/lib/messaging";

export const dynamic = "force-dynamic";

function validSecret(given: string | null): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Update = {
  update_id?: number;
  message?: {
    message_id?: number; text?: string;
    chat?: { id?: number; type?: string }; from?: { id?: number; language_code?: string };
    contact?: { phone_number?: string; user_id?: number };
  };
};

const T = {
  en: { share: "Share my number", ask: "To get your code, tap the button to share your phone number.", stopped: "Done. You will not receive further promotions.", stoppedAll: "Done. You will not receive any further messages.", bad: "This link is not valid or has expired. Please start again on the website.", fail: "Sorry, this did not work. Please start again on the website." },
  fr: { share: "Partager mon numéro", ask: "Pour recevoir votre code, touchez le bouton pour partager votre numéro.", stopped: "C'est fait. Vous ne recevrez plus de promotions.", stoppedAll: "C'est fait. Vous ne recevrez plus aucun message.", bad: "Ce lien n'est pas valide ou a expiré. Recommencez sur le site.", fail: "Désolé, cela n'a pas fonctionné. Recommencez sur le site." },
};

export async function POST(req: Request) {
  if (!process.env.TELEGRAM_WEBHOOK_SECRET) return new Response("Not configured", { status: 503 });
  if (!validSecret(req.headers.get("x-telegram-bot-api-secret-token"))) return new Response("Forbidden", { status: 403 });
  let u: Update;
  try { u = await req.json(); } catch { return new Response("Bad request", { status: 400 }); }
  const m = u.message;
  const chat = m?.chat?.id;
  if (!m || chat === undefined || m.chat?.type !== "private" || u.update_id === undefined) return new Response("ok");
  const sql = db();
  const id = String(chat);
  const lang = m.from?.language_code?.startsWith("fr") ? "fr" : "en";
  if (!(await firstSeen(sql, `tg:${u.update_id}`))) return new Response("ok");

  if (m.contact?.phone_number) {
    const r = await completeContact(sql, {
      channel: "telegram", id, phone: m.contact.phone_number,
      fromUserId: String(m.from?.id ?? ""), contactUserId: m.contact.user_id === undefined ? null : String(m.contact.user_id),
    });
    if (r.ok) await deliverQueued(sql, "telegram", (c, t) => sendText("telegram", c, t));
    else await sendText("telegram", id, T[lang].fail);
    return new Response("ok");
  }
  const text = (m.text ?? "").trim();
  const start = /^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{8,64})$/.exec(text);
  if (start) {
    const b = await bindStart(sql, "telegram", start[1], id);
    if (b.ok) await sendText("telegram", id, T[b.lang].ask, { requestContact: T[b.lang].share });
    else await sendText("telegram", id, T[lang].bad);
    return new Response("ok");
  }
  // /stop beendet Werbung, /stopall alle Nachrichten; STOP-Woerter wie ueberall.
  const cmd = text.toLowerCase().replace(/@\w+$/, "");
  const scope = cmd === "/stop" ? "promo" : cmd === "/stopall" ? "all" : parseStop(text);
  if (scope) {
    const phone = await phoneForChat(sql, "telegram", id);
    if (phone) {
      await handleStop(sql, { phone, scope, channel: "telegram", messageId: `tgstop:${u.update_id}` });
      await sendText("telegram", id, scope === "all" ? T[lang].stoppedAll : T[lang].stopped);
    }
    return new Response("ok");
  }
  if (text) {
    const answer = await reply(sql, { channel: "telegram", id, text, lang });
    if (answer) await sendText("telegram", id, answer);
  }
  return new Response("ok");
}
