import type { Metadata } from "next";
import BlogChrome, { AuthorLine } from "@/components/BlogChrome";
import { choosePost, listPublished, pickLang } from "@/lib/blog-read";
import { tenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const COPY = {
  en: {
    title: "Blog",
    empty: "No published articles yet.",
    read: "Read article",
    author: "Author",
    errorTitle: "The blog is temporarily unavailable.",
    errorText: "The articles could not be loaded. Please try again in a moment.",
    retry: "Try again",
    home: "Home",
  },
  fr: {
    title: "Blog",
    empty: "Aucun article publié pour le moment.",
    read: "Lire l'article",
    author: "Auteur",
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
        <h1>{copy.title}</h1>
        <section className="card">
          <h2 className="error">{copy.errorTitle}</h2>
          <p>{copy.errorText}</p>
          <p>
            <a className="btn" href={`/blog?lang=${lang}`}>{copy.retry}</a>{" "}
            <a href="/">{copy.home}</a>
          </p>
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
      <h1>{copy.title}</h1>
      {groups.size === 0 ? <p className="muted">{copy.empty}</p> : [...groups.entries()].map(([slug, items]) => {
        const post = choosePost(items, lang);
        if (!post) return null;
        const category = lang === "fr" ? post.categoryFr ?? post.categoryEn : post.categoryEn ?? post.categoryFr;
        return (
          <section className="card" key={slug}>
            {category ? <p className="muted small">{category}</p> : null}
            <h2><a href={`/blog/${post.slug}?lang=${post.lang}`}>{post.title}</a></h2>
            {post.excerpt ? <p>{post.excerpt}</p> : null}
            <AuthorLine name={post.authorName} url={post.authorUrl} role={post.authorRole} label={copy.author} />
            <p><a href={`/blog/${post.slug}?lang=${post.lang}`}>{copy.read}</a></p>
          </section>
        );
      })}
    </BlogChrome>
  );
}
