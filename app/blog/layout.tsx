import type { Metadata } from "next";
import { tenant } from "@/lib/tenant";

const brand = tenant();

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: `Blog · ${brand.name}`, template: `%s · ${brand.name}` },
  robots: { index: true, follow: true },
  alternates: { types: { "application/rss+xml": `${brand.siteUrl}/feed.xml` } },
};

export default function BlogLayout({ children }: { children: React.ReactNode }) {
  return children;
}
