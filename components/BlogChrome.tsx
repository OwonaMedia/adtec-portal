import { siteChrome } from "@/lib/site-content";
import { tenant } from "@/lib/tenant";
import BlogMenuToggle from "./BlogMenuToggle";

function authorHref(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function AuthorLine({
  name, url, role, label,
}: { name: string; url: string | null; role: string | null; label: string }) {
  const href = authorHref(url);
  return (
    <p className="muted">
      {label}: {href ? <a href={href} rel="author">{name}</a> : <span>{name}</span>}
      {role ? ` · ${role}` : ""}
    </p>
  );
}

export default function BlogChrome({
  lang, slug, children,
}: { lang: "en" | "fr"; slug?: string; children: React.ReactNode }) {
  const brand = tenant();
  const en = slug ? `/blog/${slug}?lang=en` : "/blog?lang=en";
  const fr = slug ? `/blog/${slug}?lang=fr` : "/blog?lang=fr";
  // Kopf- und Fusszeile der Website (aus index.html, derselbe Stand wie auf
  // den statischen Seiten). Das Mandanten-CSS dazu lädt app/blog/layout.tsx.
  const chrome = siteChrome(lang, en, fr);
  if (!chrome) {
    // Fallback: index.html nicht lesbar – einfacher Kopf wie bisher, nie leer.
    const copy = lang === "fr"
      ? { archive: "Articles déjà en ligne", label: "Langue" }
      : { archive: "Earlier articles", label: "Language" };
    return (
      <div className="public-blog">
        <BlogMenuToggle />
        <header className="blog-top">
          <a href="/">{brand.name}</a>
          <nav aria-label={copy.label}>
            <a href={en} hrefLang="en" lang="en">EN</a>
            {" / "}
            <a href={fr} hrefLang="fr" lang="fr">FR</a>
            {" · "}
            <a href="/blog.html">{copy.archive}</a>
          </nav>
        </header>
        {children}
        <footer>
          <p className="muted" style={{ textAlign: "center" }}>
            <a href="/impressum.html">Impressum</a>
          </p>
        </footer>
      </div>
    );
  }
  return (
    <>
      <BlogMenuToggle />
      <div dangerouslySetInnerHTML={{ __html: chrome.header }} />
      {children}
      <div dangerouslySetInnerHTML={{ __html: chrome.footer }} />
    </>
  );
}
