import type { Metadata } from "next";
import { loadTheme } from "@/lib/site-content";
import { tenant } from "@/lib/tenant";

const brand = tenant();

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: `Blog · ${brand.name}`, template: `%s · ${brand.name}` },
  robots: { index: true, follow: true },
  alternates: { types: { "application/rss+xml": `${brand.siteUrl}/feed.xml` } },
};

// Der gewählte Website-Stil gilt auch für den Blog: derselbe Stand wie auf
// den 6 Seiten, aus derselben Zeile in site_settings. Klassisch braucht
// keinen Link, die Standardfarben kommen aus globals.css.
export default async function BlogLayout({ children }: { children: React.ReactNode }) {
  const theme = await loadTheme();
  return (
    <>
      {theme !== "classic" ? <link rel="stylesheet" href={`/theme/${theme}`} /> : null}
      {children}
    </>
  );
}
