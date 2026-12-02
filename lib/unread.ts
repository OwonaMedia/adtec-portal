import { cache } from "react";
import { db } from "./db";

// Anzahl ungelesener Nachrichten (Kanaele und Direktnachrichten), ohne eigene.
export const unreadCount = cache(async (userId: string, role: string): Promise<number> => {
  const rows = await db()`
    select count(*)::int as n
    from messages m
    left join message_reads r on r.user_id = ${userId}
      and r.scope = case when m.channel = 'dm' then 'dm:' || m.author_id::text else m.channel end
    where m.author_id is distinct from ${userId}
      and m.created_at > coalesce(r.seen_at, '-infinity'::timestamptz)
      and (m.channel = 'all'
        or (m.channel like 'role:%' and (${role === "owner"} or m.channel = ${"role:" + role}))
        or (m.channel = 'dm' and m.to_user = ${userId}))`;
  return Number(rows[0]?.n ?? 0);
});

export async function markRead(userId: string, scope: string) {
  await db()`insert into message_reads (user_id, scope, seen_at) values (${userId}, ${scope}, now())
    on conflict (user_id, scope) do update set seen_at = now()`;
}
