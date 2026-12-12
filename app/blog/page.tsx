import type { Metadata } from "next";
import BlogChrome from "@/components/BlogChrome";
import { choosePost, formatPostDate, listPublished, pickLang } from "@/lib/blog-read";
import { tenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const COPY = {
  en: {
    title: "Blog",
    heroEyebrow: "THE BLOG",
    heroTitle: "Building and renovation insights.",
    heroText: "Practical guides for building and renovating a home in Cameroon, published by {legal}.",
    empty: "No published articles yet.",
    read: "Read article",
    archive: "Earlier articles",
    errorTitle: "The blog is temporarily unavailable.",
    errorText: "The articles could not be loaded. Please try again in a moment.",
    retry: "Try again",
    home: "Home",
  },
  fr: {
    title: "Blog",
    heroEyebrow: "LE BLOG",
    heroTitle: "Conseils de construction et de rénovation.",
    heroText: "Guides pratiques pour construire et rénover une maison au Cameroun, publiés par {legal}.",
    empty: "Aucun article publié pour le moment.",
    read: "Lire l'article",
    archive: "Articles déjà en ligne",
    errorTitle: "Le blog est temporairement indisponible.",
    errorText: "Les articles n'ont pas pu être chargés. Veuillez réessayer dans un moment.",
    retry: "Réessayer",
    home: "Accueil",
  },
} as const;

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ lang?: string }> }): Promise<Metadata> {
  const lang = pickLang((await searchParams).lang);
  const brand = tenant();
  return {
    title: COPY[lang].title,
    description: COPY[lang].title,
    robots: { index: true, follow: true },
    alternates: {
      canonical: `${brand.siteUrl}/blog?lang=${lang}`,
      languages: {
        en: `${brand.siteUrl}/blog?lang=en`,
        fr: `${brand.siteUrl}/blog?lang=fr`,
        "x-default": `${brand.siteUrl}/blog?lang=en`,
      },
    },
  };
}


export default async function BlogIndex({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const lang = pickLang((await searchParams).lang);
  const copy = COPY[lang];
  const brand = tenant();
  let rows: Awaited<ReturnType<typeof listPublished>>;
  try {
    rows = await listPublished();
  } catch {
    // Absichtlich ohne Fehlerdetails: Weder Besucher noch Server-Log bekommen
    // die DB-Fehlermeldung zu sehen (Verbindungsfehler können Zugangsdaten
    // enthalten). Statt eines abgebrochenen Streams gibt es eine sichtbare
    // Fehlermeldung im Portal-Design.
    console.error("blog index: listPublished failed");
    return (
      <BlogChrome lang={lang}>
        <section className="section">
          <div className="container">
            <div className="card">
              <h2 className="error">{copy.errorTitle}</h2>
              <p>{copy.errorText}</p>
              <p>
                <a className="btn" href={`/blog?lang=${lang}`}>{copy.retry}</a>{" "}
                <a href="/">{copy.home}</a>
              </p>
            </div>
          </div>
        </section>
      </BlogChrome>
    );
  }
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = groups.get(row.slug) ?? [];
    list.push(row);
    groups.set(row.slug, list);
  }
  return (
    <BlogChrome lang={lang}>
      <section className="page-hero">
        <div className="container">
          <span className="eyebrow">{copy.heroEyebrow}</span>
          <h1>{copy.heroTitle}</h1>
          <p>{copy.heroText.replace("{legal}", brand.legalName)}</p>
        </div>
      </section>
      <section className="section">
        <div className="container">
          {groups.size === 0 ? <p className="lead">{copy.empty}</p> : (
            <div className="blog-grid">
              {[...groups.entries()].map(([slug, items]) => {
                const post = choosePost(items, lang);
                if (!post) return null;
                const when = formatPostDate(post.publishedAt, lang);
                const href = `/blog/${post.slug}?lang=${post.lang}`;
                return (
                  <article className="post-card" key={slug}>
                    {post.videoUrl ? (
                      <video className="post-card-image" controls preload="metadata" src={post.videoUrl} poster={post.coverImageUrl ?? undefined} />
                    ) : post.coverImageUrl ? (
                      <a href={href} className="post-card-image">
                        <img src={post.coverImageUrl} alt="" loading="lazy" />
                      </a>
                    ) : null}
                    <div className="post-card-body">
                      {when ? <time className="post-meta" dateTime={post.publishedAt ?? undefined}>{when}</time> : null}
                      <h3><a href={href}>{post.title}</a></h3>
                      {post.excerpt ? <p>{post.excerpt}</p> : null}
                      <a className="text-link" href={href}>
                        <span>{copy.read}</span>
                        <span aria-hidden="true">→</span>
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <p>
            <a className="text-link" href="/blog.html">
              <span>{copy.archive}</span>
              <span aria-hidden="true">→</span>
            </a>
          </p>
        </div>
      </section>
    </BlogChrome>
  );
}
