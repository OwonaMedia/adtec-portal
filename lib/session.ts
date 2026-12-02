import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash } from "node:crypto";
import { db } from "./db";
import { newToken, sha256 } from "./crypto";
import { isLang, translator, type Lang } from "./i18n";
import { levelFor, type Level, type ModuleKey } from "./roles";

const COOKIE = "lw_session";
const LANG_COOKIE = "lw_lang";
const DAYS = 7;

export type User = { id: string; email: string; name: string; role: string; lang: Lang };

export async function startSession(userId: string) {
  const token = newToken();
  await db()`insert into sessions (token_hash, user_id, expires_at)
    values (${sha256(token)}, ${userId}, now() + make_interval(days => ${DAYS}::int))`;
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: DAYS * 86400,
  });
}

export async function endSession() {
  const c = await cookies();
  const token = c.get(COOKIE)?.value;
  if (token) await db()`delete from sessions where token_hash = ${sha256(token)}`;
  c.delete(COOKIE);
}

export const currentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const rows = await db()`
    select u.id, u.email, u.name, u.role, u.lang
    from sessions s join users u on u.id = s.user_id
    where s.token_hash = ${sha256(token)} and s.expires_at > now() and u.active`;
  if (!rows.length) return null;
  const r = rows[0];
  return { id: r.id, email: r.email, name: r.name, role: r.role, lang: isLang(r.lang) ? r.lang : "fr" };
});

// Seite oder Aktion verlangt Anmeldung und mindestens `min` auf dem Modul.
export async function requireUser(mod: ModuleKey, min: Level = 1): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (levelFor(u.role, mod) < min) redirect("/dashboard");
  return u;
}

export async function getLang(): Promise<Lang> {
  const u = await currentUser();
  if (u) return u.lang;
  const c = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(c) ? c : "fr";
}

export async function getT() {
  const lang = await getLang();
  return { lang, t: translator(lang) };
}

export async function setLangCookie(lang: Lang) {
  (await cookies()).set(LANG_COOKIE, lang, { path: "/", maxAge: 365 * 86400, sameSite: "lax", secure: true });
}

async function clientId(): Promise<string> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  return createHash("sha256").update(ip).digest("hex").slice(0, 24); // keine Klar-IP
}

// Einfaches Rate-Limit: max. `limit` Versuche pro `windowSec` und Client.
export async function rateLimited(bucket: string, limit: number, windowSec: number): Promise<boolean> {
  const key = `${bucket}:${await clientId()}`;
  const rows = await db()`
    insert into rate_limits (key, window_start, count) values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec}::float8)
                   then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec}::float8)
                          then now() else rate_limits.window_start end
    returning count`;
  return Number(rows[0].count) > limit;
}

export async function audit(userId: string | null, action: string, detail?: string) {
  await db()`insert into audit_log (user_id, action, detail) values (${userId}, ${action}, ${detail ?? null})`;
}
