import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { normalizePhone, parseStop } from "@/lib/codes-core";
import { handleStop } from "@/lib/codes-service";

export const dynamic = "force-dynamic";

// Meta-Webhook-Verifizierung.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

function validSignature(raw: string, header: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

type Msg = { id?: string; from?: string; type?: string; text?: { body?: string } };

export async function POST(req: Request) {
  if (!process.env.WHATSAPP_APP_SECRET) return new Response("Not configured", { status: 503 });
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Invalid signature", { status: 401 });
  let body: { entry?: { changes?: { value?: { messages?: Msg[] } }[] }[] };
  try { body = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }
  for (const e of body.entry ?? []) for (const c of e.changes ?? []) for (const m of c.value?.messages ?? []) {
    if (m.type !== "text" || !m.id || !m.from) continue;
    const scope = parseStop(m.text?.body);
    const phone = normalizePhone(`+${m.from}`);
    if (scope && phone) await handleStop(db(), { phone, scope, channel: "whatsapp", messageId: m.id });
  }
  return new Response("ok", { status: 200 });
}
