import { unreadCount } from "@/lib/unread";

export default async function Unread({ userId, role }: { userId: string; role: string }) {
  const n = await unreadCount(userId, role);
  if (n === 0) return null;
  return <span className="badge" aria-label={`${n} unread`}> {n > 99 ? "99+" : n}</span>;
}
