import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import "./globals.css";
import AppEnhance from "@/components/AppEnhance";
import { tenant } from "@/lib/tenant";

const brand = tenant();
const c = brand.colors;

export const metadata: Metadata = {
  title: brand.name,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  appleWebApp: { capable: true, title: brand.name, statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: c.themeLight }, { media: "(prefers-color-scheme: dark)", color: c.themeDark }],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const headerList = await headers();
  const hinted = headerList.get("x-public-lang");
  const cookieLang = (await cookies()).get("lw_lang")?.value;
  const lang = hinted === "en" || hinted === "fr" ? hinted : cookieLang;
  const css = `:root{--accent:${c.accent};--accent-ink:${c.accentInk}}@media (prefers-color-scheme: dark){:root{--accent:${c.accentDark};--accent-ink:${c.accentInkDark}}}`;
  // Der Blog bringt seine eigene Seite mit (Kopfzeile, Hero, Fusszeile aus
  // dem Website-Design, siehe BlogChrome): kein <main>-Rahmen und kein
  // Impressum-Footer des Root-Layouts, sonst gäbe es zwei Fusszeilen und
  // keinen vollflächigen Hero. Alles andere bleibt unverändert.
  if (headerList.get("x-blog-page") === "1") {
    return (
      <html lang={lang === "en" ? "en" : "fr"}>
        <body>
          <style>{css}</style>
          <AppEnhance />
          {children}
        </body>
      </html>
    );
  }
  return (
    <html lang={lang === "en" ? "en" : "fr"}>
      <body>
        <style>{css}</style>
        <AppEnhance />
        <main>{children}</main>
        <footer className="site-footer muted">
          <a href="/impressum.html">Impressum</a>
        </footer>
      </body>
    </html>
  );
}
