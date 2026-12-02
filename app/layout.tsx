import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "./globals.css";
import AppEnhance from "@/components/AppEnhance";

export const metadata: Metadata = {
  title: "ADTEC",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  appleWebApp: { capable: true, title: "ADTEC", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#1d5a3c" }, { media: "(prefers-color-scheme: dark)", color: "#131614" }],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const c = (await cookies()).get("lw_lang")?.value;
  return (
    <html lang={c === "en" ? "en" : "fr"}>
      <body>
        <AppEnhance />
        <main>{children}</main>
        <footer className="site-footer muted">
          <a href="/impressum.html">Impressum</a>
        </footer>
      </body>
    </html>
  );
}
