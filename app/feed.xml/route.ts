import { rssFeed } from "@/lib/blog-meta";
import { listPublished } from "@/lib/blog-read";
import { tenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function GET() {
  const brand = tenant();
  const posts = await listPublished();
  const xml = rssFeed({
    title: `${brand.name} Blog`,
    link: `${brand.siteUrl}/blog`,
    description: brand.legalName,
    items: posts.map((post) => ({
      title: post.title,
      link: `${brand.siteUrl}/blog/${post.slug}?lang=${post.lang}`,
      description: post.excerpt || post.title,
      publishedAt: post.publishedAt,
      authorName: post.authorName,
      lang: post.lang,
    })),
  });
  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
