export type ArticleMeta = {
  title: string;
  description: string;
  url: string;
  lang: string;
  publishedAt: string | null;
  image: string | null;
  authorName: string;
  authorUrl: string | null;
  authorRole: string | null;
  publisherName: string;
  publisherUrl: string;
};

export function articleJsonLd(input: ArticleMeta): Record<string, unknown> {
  const author: Record<string, string> = { "@type": "Person", name: input.authorName };
  if (input.authorUrl) author.url = input.authorUrl;
  if (input.authorRole) author.jobTitle = input.authorRole;
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: input.title,
    description: input.description,
    inLanguage: input.lang,
    mainEntityOfPage: input.url,
    author,
    publisher: { "@type": "Organization", name: input.publisherName, url: input.publisherUrl },
  };
  if (input.publishedAt) data.datePublished = input.publishedAt;
  if (input.image) data.image = input.image;
  return data;
}

export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function mergeSitemap(staticXml: string, entries: Array<{ loc: string; lastmod?: string | null }>): string {
  const existing = new Set([...staticXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]));
  const extra = entries
    .filter((entry) => entry.loc && !existing.has(entry.loc))
    .map((entry) => {
      const lastmod = entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod.slice(0, 10))}</lastmod>` : "";
      return `<url><loc>${escapeXml(entry.loc)}</loc>${lastmod}</url>`;
    })
    .join("");
  if (!extra) return staticXml.includes("<urlset") ? staticXml : wrapSitemap(extra);
  if (!staticXml.includes("</urlset>")) return wrapSitemap(extra);
  return staticXml.replace("</urlset>", `${extra}</urlset>`);
}

function wrapSitemap(body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
}

export type FeedItem = {
  title: string;
  link: string;
  description: string;
  publishedAt: string | null;
  authorName: string;
  lang: string;
};

export function rssFeed(input: { title: string; link: string; description: string; items: FeedItem[] }): string {
  const items = input.items.map((item) => {
    const date = item.publishedAt ? `<pubDate>${escapeXml(new Date(item.publishedAt).toUTCString())}</pubDate>` : "";
    return `<item><title>${escapeXml(item.title)}</title><link>${escapeXml(item.link)}</link><guid>${escapeXml(item.link)}</guid>${date}<description>${escapeXml(item.description)}</description><dc:creator>${escapeXml(item.authorName)}</dc:creator><language>${escapeXml(item.lang)}</language></item>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>${escapeXml(input.title)}</title><link>${escapeXml(input.link)}</link><description>${escapeXml(input.description)}</description>${items}</channel></rss>`;
}
