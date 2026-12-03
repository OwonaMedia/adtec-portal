import { db } from "@/lib/db";
import { hasDatabase } from "@/lib/blog-read";

export const dynamic = "force-dynamic";

const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  if (!UUID.test(id) || !hasDatabase()) return new Response("not found", { status: 404 });
  const rows = await db()`select content_type, bytes from media_assets where id = ${id}`;
  if (!rows.length) return new Response("not found", { status: 404 });
  const type = String(rows[0].content_type);
  if (!TYPES.has(type)) return new Response("not found", { status: 404 });
  const bytes = rows[0].bytes as Uint8Array;
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
