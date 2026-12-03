import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { deliverAnswers, deliverQueued } from "@/lib/codes-service";
import { sendText } from "@/lib/messaging";

export const dynamic = "force-dynamic";

// Versand-Job (Cron, z. B. jede Minute). Nur mit CRON_SECRET; ohne gesetztes Secret immer 403.
function ok(h: string | null): boolean {
  const s = process.env.CRON_SECRET;
  const given = (h ?? "").replace(/^Bearer /, "");
  if (!s || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(s);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run() {
  const sql = db();
  const tg = await deliverQueued(sql, "telegram", (id, t) => sendText("telegram", id, t));
  const fb = await deliverQueued(sql, "messenger", (id, t) => sendText("messenger", id, t));
  const ans = await deliverAnswers(sql, (c, id, t) => sendText(c, id, t));
  return Response.json({ telegram: tg, messenger: fb, answers: ans });
}

// Vercel-Cron ruft GET auf. POST bleibt fuer einen externen Cron.
export async function GET(req: Request) {
  if (!ok(req.headers.get("authorization"))) return new Response("forbidden", { status: 403 });
  return run();
}

export async function POST(req: Request) {
  if (!ok(req.headers.get("authorization"))) return new Response("forbidden", { status: 403 });
  return run();
}
