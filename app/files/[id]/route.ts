import { db } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { access, isKind } from "@/lib/files";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });

  const rows = await db()`select kind, owner_id, name, mime, data from attachments where id = ${id}`;
  if (!rows.length || !isKind(String(rows[0].kind))) return new Response("Not found", { status: 404 });
  const a = await access(u, rows[0].kind as never, String(rows[0].owner_id));
  if (!a.read) return new Response("Not found", { status: 404 });

  const name = String(rows[0].name);
  const mime = String(rows[0].mime);
  const inline = mime === "application/pdf" || mime.startsWith("image/");
  const body = new Uint8Array(rows[0].data as Buffer);
  return new Response(body, {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(body.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
