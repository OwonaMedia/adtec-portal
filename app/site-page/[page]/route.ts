import { renderPage } from "@/lib/site-content";

export const dynamic = "force-dynamic";

// Öffentliche Seiten mit den Änderungen aus /site. Kurz im CDN-Cache, damit eine Änderung
// nach spätestens einer Minute sichtbar ist.
export async function GET(_req: Request, ctx: { params: Promise<{ page: string }> }) {
  const html = await renderPage((await ctx.params).page);
  if (html === null) return new Response("not found", { status: 404 });
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
    },
  });
}
