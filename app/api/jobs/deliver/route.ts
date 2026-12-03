import { db } from "@/lib/db";
import { deliverAnswers, deliverQueued } from "@/lib/codes-service";
import { cronGate } from "@/lib/cron-auth";
import { logJobError } from "@/lib/job-log";
import { sendText } from "@/lib/messaging";

export const dynamic = "force-dynamic";

// Externer Cron (Contabo). CRON_SECRET kommt aus der Umgebung dieses Mandanten.
async function run(req: Request) {
  const denied = cronGate(req.headers.get("authorization"), process.env.CRON_SECRET);
  if (denied) return denied;
  try {
    const sql = db();
    const tg = await deliverQueued(sql, "telegram", (id, t) => sendText("telegram", id, t));
    const fb = await deliverQueued(sql, "messenger", (id, t) => sendText("messenger", id, t));
    const ans = await deliverAnswers(sql, (c, id, t) => sendText(c, id, t));
    return Response.json({ telegram: tg, messenger: fb, answers: ans });
  } catch (error) {
    const code = logJobError("deliver job failed", error);
    return Response.json({ ok: false, error: code }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return run(req);
}

export async function POST(req: Request) {
  return run(req);
}
