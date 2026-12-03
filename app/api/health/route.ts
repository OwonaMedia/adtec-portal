import { db } from "@/lib/db";
import { cronGate } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";

// Zahlen zum Versandstau, keine Personendaten. Trotzdem nicht öffentlich: jeder Aufruf liest die Datenbank.
const MAX_AGE_MIN = 15;

export async function GET(req: Request) {
  const denied = cronGate(req.headers.get("authorization"), process.env.CRON_SECRET);
  if (denied) return denied;
  try {
    const sql = db();
    const [o] = await sql`select count(*)::int as n, coalesce(extract(epoch from now() - min(created_at)) / 60, 0)::int as oldest_min from outbox where status = 'queued'`;
    const [h] = await sql`select count(*)::int as n from handoffs where status = 'closed' and answer is not null and delivery is null`;
    const healthy = o.oldest_min <= MAX_AGE_MIN;
    return Response.json({ db: "ok", outboxQueued: o.n, outboxOldestMin: o.oldest_min, answersUndelivered: h.n, healthy }, { status: healthy ? 200 : 503 });
  } catch {
    return Response.json({ db: "error", healthy: false }, { status: 503 });
  }
}
