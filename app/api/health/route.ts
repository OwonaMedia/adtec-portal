import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// Monitoring: DB erreichbar, Rueckstau im Versand. Nur mit CRON_SECRET; liefert nur Zahlen, keine Personendaten.
const MAX_AGE_MIN = 15;

function ok(h: string | null): boolean {
  const s = process.env.CRON_SECRET;
  const given = (h ?? "").replace(/^Bearer /, "");
  if (!s || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(s);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!ok(req.headers.get("authorization"))) return new Response("forbidden", { status: 403 });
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
