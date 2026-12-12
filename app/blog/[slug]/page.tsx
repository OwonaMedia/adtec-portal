import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BlogChrome, { AuthorLine } from "@/components/BlogChrome";
import { articleJsonLd, jsonLdScript } from "@/lib/blog-meta";
import { insertServiceCard, serviceBySlug, servicesOf } from "@/lib/blog-admin";
import { choosePost, formatPostDate, pickLang, postsBySlug, type BlogRow } from "@/lib/blog-read";
import { safeHtml } from "@/lib/markdown";
import { tenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const COPY = {
  en: { author: "Author", back: "All articles", other: "Lire en français" },
  fr: { author: "Auteur", back: "Tous les articles", other: "Read in English" },
} as const;

function absolute(siteUrl: string, slug: string, lang: string): string {
  return `${siteUrl}/blog/${slug}?lang=${lang}`;
}

export async function generateMetadata({
  params, searchParams,
}: { params: Promise<{ slug: string }>; searchParams: Promise<{ lang?: string }> }): Promise<Metadata> {
  const slug = (await params).slug;
  const lang = pickLang((await searchParams).lang);
  const rows = await postsBySlug(slug);
  const post = choosePost(rows, lang);
  const brand = tenant();
  if (!post) return { title: "Blog", robots: { index: false, follow: false } };
  const languages: Record<string, string> = {};
  for (const row of rows) languages[row.lang] = absolute(brand.siteUrl, slug, row.lang);
  if (rows.some((row) => row.lang === "en")) languages["x-default"] = absolute(brand.siteUrl, slug, "en");
  return {
    title: post.seoTitle || post.title,
    description: post.seoDescription || post.excerpt || post.title,
    robots: { index: true, follow: true },
    alternates: { canonical: absolute(brand.siteUrl, slug, post.lang), languages },
  };
}

function jsonFor(post: BlogRow, siteUrl: string, publisher: string): string {
  return jsonLdScript(articleJsonLd({
    title: post.title,
    description: post.seoDescription || post.excerpt || post.title,
    url: absolute(siteUrl, post.slug, post.lang),
    lang: post.lang,
    publishedAt: post.publishedAt,
    image: post.coverImageUrl,
    authorName: post.authorName,
    authorUrl: post.authorUrl,
    authorRole: post.authorRole,
    publisherName: publisher,
    publisherUrl: siteUrl,
  }));
}

export default async function BlogArticle({
  params, searchParams,
}: { params: Promise<{ slug: string }>; searchParams: Promise<{ lang?: string }> }) {
  const slug = (await params).slug;
  const lang = pickLang((await searchParams).lang);
  const rows = await postsBySlug(slug);
  const post = choosePost(rows, lang);
  if (!post) notFound();
  const brand = tenant();
  const copy = COPY[lang];
  const other = rows.find((row) => row.lang !== post.lang);
  const category = lang === "fr" ? post.categoryFr ?? post.categoryEn : post.categoryEn ?? post.categoryFr;
  const when = formatPostDate(post.publishedAt, lang);
  // Passendes Angebot zwischen den Absätzen, wenn der Owner eines gewählt hat.
  const service = serviceBySlug(servicesOf(), post.serviceSlug);
  const body = insertServiceCard(post.bodyHtml, service, lang);
  return (
    <BlogChrome lang={lang} slug={slug}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonFor(post, brand.siteUrl, brand.legalName) }} />
      <article className="post">
        <div className="container">
          <div className="post-column">
            <p><a href={`/blog?lang=${lang}`}>{copy.back}</a></p>
            {category ? <p className="muted small">{category}</p> : null}
            <h1>{post.title}</h1>
            <AuthorLine name={post.authorName} url={post.authorUrl} role={post.authorRole} label={copy.author} />
            {when ? <p className="muted small"><time dateTime={post.publishedAt ?? undefined}>{when}</time></p> : null}
            {other ? <p><a href={`/blog/${slug}?lang=${other.lang}`} hrefLang={other.lang}>{copy.other}</a></p> : null}
            {post.videoUrl ? <p><video className="cover" controls preload="metadata" src={post.videoUrl} poster={post.coverImageUrl ?? undefined} /></p> : post.coverImageUrl ? <p><img className="cover" src={post.coverImageUrl} alt="" /></p> : null}
            {post.excerpt ? <p><strong>{post.excerpt}</strong></p> : null}
            <div className="prose" dangerouslySetInnerHTML={{ __html: safeHtml(body) }} />
          </div>
        </div>
      </article>
    </BlogChrome>
  );
}
