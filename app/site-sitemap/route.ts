import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { mergeSitemap } from "@/lib/blog-meta";
import { hasDatabase, listPublished } from "@/lib/blog-read";
import { tenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function GET() {
  const brand = tenant();
  const file = join(process.cwd(), "public", "sitemap.xml");
  const staticXml = existsSync(file)
    ? readFileSync(file, "utf8")
    : `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${brand.siteUrl}/</loc></url></urlset>`;
  const posts = hasDatabase() ? await listPublished() : [];
  const entries = [
    { loc: `${brand.siteUrl}/blog` },
    ...posts.map((post) => ({
      loc: `${brand.siteUrl}/blog/${post.slug}?lang=${post.lang}`,
      lastmod: post.publishedAt,
    })),
  ];
  const xml = mergeSitemap(staticXml, entries);
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
