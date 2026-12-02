import type { Chan } from "./codes-service";

// Versand an Telegram / Messenger. Ohne Zugangsdaten wird nichts gesendet (Testmodus: MESSAGING_MOCK=1 gilt als gesendet).
// Zugangsdaten gehoeren in den Secret-Manager, nicht ins Repository.
export type Button = { requestContact?: string; requestPhone?: boolean };

export async function sendText(channel: Chan, id: string, text: string, btn?: Button): Promise<boolean> {
  if (process.env.MESSAGING_MOCK === "1") return true;
  try {
    if (channel === "telegram") {
      const token = process.env.TELEGRAM_BOT_TOKEN;
      if (!token) return false;
      const reply_markup = btn?.requestContact
        ? { keyboard: [[{ text: btn.requestContact, request_contact: true }]], resize_keyboard: true, one_time_keyboard: true }
        : { remove_keyboard: true };
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: id, text, reply_markup }),
      });
      return r.ok;
    }
    const token = process.env.MESSENGER_PAGE_TOKEN;
    const ver = process.env.MESSENGER_GRAPH_VERSION; // bewusst ohne Standardwert: aktuelle Version aus der Anbieterdoku
    if (!token || !ver) return false;
    const message: Record<string, unknown> = { text };
    if (btn?.requestPhone) message.quick_replies = [{ content_type: "user_phone_number" }];
    const r = await fetch(`https://graph.facebook.com/${ver}/me/messages`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ recipient: { id }, messaging_type: "RESPONSE", message }),
    });
    return r.ok;
  } catch {
    return false;
  }
}
