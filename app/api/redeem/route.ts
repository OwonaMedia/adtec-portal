import { db } from "@/lib/db";
import { safeEqual } from "@/lib/crypto";
import { recordRedemption } from "@/lib/codes-service";

export const dynamic = "force-dynamic";

// Online-Einloesung durch das Bestell-/Zahlungssystem. Idempotent ueber order_ref.
// profit_xaf ist optional (Gewinn der Bestellung): ohne ihn bleibt der Provisionsbetrag leer,
// weil die Provision ein Prozentsatz des Gewinns ist, nicht des Auftragswerts.
export async function POST(req: Request) {
  const key = process.env.REDEEM_API_KEY;
  if (!key) return Response.json({ error: "not_configured" }, { status: 503 });
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ") || !safeEqual(auth.slice(7), key)) return Response.json({ error: "unauthorized" }, { status: 401 });
  let b: { code?: unknown; order_ref?: unknown; order_value_xaf?: unknown; profit_xaf?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "bad_request" }, { status: 400 }); }
  const value = Number(b.order_value_xaf);
  const profit = b.profit_xaf === undefined || b.profit_xaf === null ? null : Number(b.profit_xaf);
  if (typeof b.code !== "string" || typeof b.order_ref !== "string" || !b.order_ref || b.order_ref.length > 100
    || !Number.isInteger(value) || value <= 0
    || (profit !== null && (!Number.isInteger(profit) || profit < 0))) return Response.json({ error: "bad_request" }, { status: 400 });
  const r = await recordRedemption(db(), { code: b.code, channel: "online", orderRef: b.order_ref, valueXaf: value, profitXaf: profit, userId: null });
  return r.ok ? Response.json(r) : Response.json(r, { status: r.error === "unknown_code" ? 404 : 409 });
}
