import { db } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { discountAmountXaf, isMonth, toCsv } from "@/lib/codes-core";
import { monthlyReport } from "@/lib/codes-service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = await currentUser();
  if (!u || levelFor(u.role, "codes") < 1) return new Response("Forbidden", { status: 403 });
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!isMonth(month)) return new Response("month=YYYY-MM", { status: 400 });
  const rows = await monthlyReport(db(), month);
  const csv = toCsv(
    ["date", "campaign", "code", "channel", "order_ref", "order_value_xaf", "profit_xaf", "discount_xaf", "commission_percent", "commission_xaf", "reversed", "reversal_reason"],
    rows.map((r) => [new Date(r.created_at).toISOString(), r.campaign, r.code, r.channel, r.order_ref, r.order_value_xaf,
      r.profit_xaf ?? "", discountAmountXaf(Number(r.order_value_xaf),
        r.discount_xaf === null ? null : Number(r.discount_xaf),
        r.discount_percent === null ? null : Number(r.discount_percent)) ?? "",
      r.commission_percent ?? "", r.commission_xaf ?? "", r.reversed_at ? "yes" : "no", r.reversal_reason ?? ""]),
  );
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="elcon-codes-${month}.csv"` } });
}
