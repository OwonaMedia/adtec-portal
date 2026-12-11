"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { currentUser, type User } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { normalizePhone } from "@/lib/codes-core";
import { audit, handleStop, recordRedemption, reverseRedemption } from "@/lib/codes-service";

const str = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);
const pct = (f: FormData, k: string): number | null => {
  const v = str(f, k, 10).replace(",", ".");
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : NaN;
};
// XAF-Betrag aus dem Formular: leer = nicht gesetzt (null), sonst ganze Zahl; NaN = ungueltig.
const amount = (f: FormData, k: string, allowZero: boolean): number | null => {
  const v = str(f, k, 12).replace(/[\s.]/g, "");
  if (v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && (allowZero ? n >= 0 : n > 0) ? n : NaN;
};

async function editor(owner = false): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (levelFor(u.role, "codes") < 2 || (owner && u.role !== "owner")) redirect("/codes");
  return u;
}
const back = (m: string): never => redirect(`/codes?m=${m}`);

export async function saveCampaign(f: FormData) {
  const u = await editor(true);
  const id = str(f, "id", 40);
  const commission = pct(f, "commission"), discount = pct(f, "discount");
  if (Number.isNaN(commission) || Number.isNaN(discount)) back("rate");
  const discountXaf = amount(f, "discount_xaf", false);
  if (Number.isNaN(discountXaf)) back("amount");
  const days = Number(str(f, "days", 4) || 30);
  if (!Number.isInteger(days) || days < 1 || days > 365) back("days");
  if (id) {
    await db()`update campaigns set commission_percent = ${commission}, discount_percent = ${discount}, discount_xaf = ${discountXaf}, valid_days = ${days},
      active = ${f.get("active") === "on"} where id = ${id}`;
    await audit(db(), u.id, "campaign_updated", id, { commission, discount, discountXaf, days });
  } else {
    const slug = str(f, "slug", 40).toLowerCase(), prefix = str(f, "prefix", 8).toUpperCase(), name = str(f, "name", 100);
    if (!name || !/^[a-z0-9-]{2,40}$/.test(slug) || !/^[A-Z0-9]{2,8}$/.test(prefix)) back("campaign");
    try {
      await db()`insert into campaigns (name, slug, prefix, commission_percent, discount_percent, discount_xaf, valid_days)
        values (${name}, ${slug}, ${prefix}, ${commission}, ${discount}, ${discountXaf}, ${days})`;
    } catch { back("exists"); }
    await audit(db(), u.id, "campaign_created", slug);
  }
  revalidatePath("/codes");
  back("saved");
}

export async function redeemLocal(f: FormData) {
  const u = await editor();
  const value = Number(str(f, "value", 12));
  const profit = amount(f, "profit", true);
  const order = str(f, "order_ref", 100);
  if (!order || !Number.isInteger(value) || value <= 0 || Number.isNaN(profit)) back("input");
  const r = await recordRedemption(db(), { code: str(f, "code", 40), channel: "local", orderRef: order, valueXaf: value, profitXaf: profit, userId: u.id });
  revalidatePath("/codes");
  back(r.ok ? "redeemed" : `e_${r.error}`);
}

export async function reverse(f: FormData) {
  const u = await editor();
  const reason = str(f, "reason", 300);
  if (reason.length < 3) back("reason");
  await reverseRedemption(db(), { redemptionId: str(f, "id", 40), reason, userId: u.id });
  revalidatePath("/codes");
  back("reversed");
}

// Widerruf per E-Mail oder auf anderem Weg wird hier eingetragen und wirkt sofort.
export async function manualStop(f: FormData) {
  await editor();
  const phone = normalizePhone(str(f, "phone", 30));
  if (!phone) back("phone");
  await handleStop(db(), { phone: phone!, scope: f.get("scope") === "all" ? "all" : "promo", channel: f.get("channel") === "email" ? "email" : "manual" });
  back("stopped");
}
