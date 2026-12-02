"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import { audit, currentUser, rateLimited, startSession } from "@/lib/session";

export async function changePassword(f: FormData) {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (await rateLimited("pwchange:" + u.id, 10, 900)) redirect("/account?e=limit");
  const cur = String(f.get("current") ?? ""), next = String(f.get("next") ?? ""), again = String(f.get("again") ?? "");
  const row = await db()`select password_hash from users where id = ${u.id}`;
  if (!verifyPassword(cur, row[0]?.password_hash)) redirect("/account?e=current");
  if (next.length < 12 || next.length > 200) redirect("/account?e=password");
  if (next !== again) redirect("/account?e=match");
  if (next === cur) redirect("/account?e=same");
  await db()`update users set password_hash = ${hashPassword(next)} where id = ${u.id}`;
  // Alle Sitzungen beenden, danach neue Sitzung nur fuer dieses Geraet.
  await db()`delete from sessions where user_id = ${u.id}`;
  await startSession(u.id);
  await audit(u.id, "password_changed");
  redirect("/account?ok=1");
}
