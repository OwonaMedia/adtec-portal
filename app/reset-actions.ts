"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { hashPassword, newToken, sha256 } from "@/lib/crypto";
import { audit, rateLimited, requireUser, startSession } from "@/lib/session";

// ---------- Passwort zurücksetzen ----------

export async function createReset(userId: string) {
  const u = await requireUser("team", 2);
  const target = await db()`select id, role from users where id = ${userId}`;
  if (!target.length || target[0].role === "owner") redirect("/team");
  const token = newToken();
  await db()`update password_resets set used_at = now() where user_id = ${userId} and used_at is null`;
  await db()`insert into password_resets (user_id, token_hash, expires_at, created_by)
    values (${userId}, ${sha256(token)}, now() + interval '24 hours', ${u.id})`;
  await audit(u.id, "reset_created", userId);
  (await cookies()).set("lw_newreset", token, {
    httpOnly: true, secure: true, sameSite: "strict", path: "/team", maxAge: 120,
  });
  redirect("/team?reset=1");
}

export async function acceptReset(token: string, f: FormData) {
  if (await rateLimited("reset", 10, 900)) redirect(`/reset/${token}?e=limit`);
  const password = String(f.get("password") ?? "");
  if (password.length < 12 || password.length > 200) redirect(`/reset/${token}?e=password`);

  const result: { id: string | null } = { id: null };
  try {
    await db().begin(async (tx) => {
      const r = await tx`select id, user_id from password_resets
        where token_hash = ${sha256(token)} and used_at is null and expires_at > now() for update`;
      if (!r.length) throw new Error("invalid");
      const usr = await tx`select id from users where id = ${r[0].user_id} and active and role <> 'owner'`;
      if (!usr.length) throw new Error("invalid");
      await tx`update users set password_hash = ${hashPassword(password)} where id = ${r[0].user_id}`;
      await tx`delete from sessions where user_id = ${r[0].user_id}`;
      await tx`update password_resets set used_at = now() where id = ${r[0].id}`;
      result.id = r[0].user_id;
    });
  } catch {
    redirect(`/reset/${token}?e=invalid`);
  }
  const uid = result.id;
  if (!uid) redirect(`/reset/${token}?e=invalid`);
  await startSession(uid);
  await audit(uid, "password_reset");
  redirect("/dashboard");
}
