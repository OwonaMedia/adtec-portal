import { themeById } from "@/lib/site-themes";

export const dynamic = "force-dynamic";

// Liefert das CSS eines Website-Stils. Das CSS ist reiner Kern-Code und
// ändert sich nur mit einem Deployment, deshalb lange im CDN-Cache.
export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  const theme = themeById((await ctx.params).name);
  if (!theme.css) return new Response("not found", { status: 404 });
  return new Response(theme.css, {
    headers: {
      "Content-Type": "text/css; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=86400, stale-while-revalidate=86400",
    },
  });
}
