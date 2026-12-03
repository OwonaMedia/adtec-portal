import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_SITE_PAGES = ["index.html", "services.html", "about.html", "faq.html", "portfolio.html"];

export type SourceSection = { key: string; heading: string; text: string };

export type SourcePage = {
  key: string;
  hash: string;
  sections: SourceSection[];
};

export type ProposedTopic = {
  title: string;
  brief: string;
  category: string;
  sourceKey: string;
};

const PAGE_NAME = /^[a-z0-9-]+\.html$/;
const SKIP_KNOWLEDGE = /\b(fee|fees|cost|costs|price|prices|pricing|quotation|quotations|quote|quotes|payment|payments|contact|whatsapp|phone|budget)\b/i;
const REJECT_TOPIC = /\b(price|prices|pricing|cost|costs|fee|fees|€|\$|fcfa|xaf|guarantee|guaranteed|garanti|gratuite?)\b/i;

function decode(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, "\"")
    .replace(/&hellip;/gi, "...")
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&#x([0-9a-f]+);/gi, (_, digits: string) => String.fromCodePoint(parseInt(digits, 16)));
}

function scrub(value: string): string {
  return decode(value.replace(/<[^>]+>/g, " "))
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ")
    .replace(/\+\d[\d\s().-]{6,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractHtmlSections(html: string): { heading: string; text: string }[] {
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ");
  const matches = [...body.matchAll(/<(h[1-3])\b([^>]*)>([\s\S]*?)<\/\1>/gi)];
  const sections: { heading: string; text: string }[] = [];
  for (let index = 0; index < matches.length; index += 1) {
    const heading = scrub(matches[index][3] ?? "");
    const start = (matches[index].index ?? 0) + matches[index][0].length;
    const end = matches[index + 1]?.index ?? body.length;
    const text = scrub(body.slice(start, end)).slice(0, 280);
    if (heading.length < 2 || heading.length > 140) continue;
    sections.push({ heading, text });
  }
  return sections;
}

export function hashSections(sections: readonly { heading: string; text: string }[]): string {
  const body = sections.map((section) => `${section.heading}\n${section.text}`).join("\n");
  return createHash("sha256").update(body).digest("hex");
}

export function extractTenantSources(id: string, cwd: string, pages: readonly string[]): SourcePage[] {
  const out: SourcePage[] = [];
  try {
    for (const page of pages) {
      try {
        if (typeof page !== "string" || !PAGE_NAME.test(page)) continue;
        const path = join(cwd, "tenants", id, "public", page);
        if (!existsSync(path)) continue;
        const sections = extractHtmlSections(readFileSync(path, "utf8")).map((section) => ({
          key: `site:${page}`,
          heading: section.heading,
          text: section.text,
        }));
        if (!sections.length) continue;
        out.push({ key: `site:${page}`, hash: hashSections(sections), sections });
      } catch {
        // Eine fehlende oder unlesbare Seite lässt die übrigen Quellen stehen.
      }
    }
  } catch {
    return [];
  }
  return out;
}

export type KnowledgeRow = { lang: string; title: string; body: string };

export function knowledgeBundle(rows: readonly KnowledgeRow[]): SourcePage | null {
  const usable = rows.filter((row) => row.title.trim() && row.body.trim());
  if (!usable.length) return null;
  const hash = hashSections([...usable]
    .map((row) => ({ heading: `${row.lang}:${row.title}`, text: row.body }))
    .sort((a, b) => a.heading.localeCompare(b.heading)));
  const seen = new Set<string>();
  const sections: SourceSection[] = [];
  const ordered = [...usable].sort((a, b) => Number(a.lang !== "en") - Number(b.lang !== "en"));
  for (const row of ordered) {
    if (SKIP_KNOWLEDGE.test(`${row.title} ${row.body}`)) continue;
    const heading = scrub(row.title);
    const slug = heading.toLowerCase();
    if (!heading || seen.has(slug)) continue;
    seen.add(slug);
    sections.push({ key: "knowledge", heading, text: scrub(row.body).slice(0, 280) });
  }
  if (!sections.length) return null;
  return { key: "knowledge", hash, sections };
}

export function diffSources(
  previous: readonly { key: string; hash: string }[],
  next: readonly { key: string; hash: string }[],
): { changed: string[]; removed: string[]; any: boolean } {
  const prior = new Map(previous.map((item) => [item.key, item.hash]));
  const keys = new Set(next.map((item) => item.key));
  const changed = next.filter((item) => prior.get(item.key) !== item.hash).map((item) => item.key);
  const removed = [...prior.keys()].filter((key) => !keys.has(key));
  return { changed, removed, any: changed.length + removed.length > 0 };
}

export function shouldRefresh(input: { anyChange: boolean; openCount: number; minOpen: number; force?: boolean }): boolean {
  if (input.force) return true;
  if (input.anyChange) return true;
  return input.openCount < input.minOpen;
}

export function normalizeTitle(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
}

function tokens(value: string): Set<string> {
  return new Set(value.split(" ").filter((word) => word.length > 2));
}

export function titlesCollide(left: string, right: string): boolean {
  const a = normalizeTitle(left);
  const b = normalizeTitle(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const leftTokens = tokens(a);
  const rightTokens = tokens(b);
  if (!leftTokens.size || !rightTokens.size) return false;
  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1;
  return shared / (leftTokens.size + rightTokens.size - shared) >= 0.82;
}

export function dedupeTopics<T extends { title: string }>(candidates: readonly T[], existing: readonly string[]): T[] {
  const kept: T[] = [];
  const names = [...existing];
  for (const item of candidates) {
    if (names.some((name) => titlesCollide(name, item.title))) continue;
    kept.push(item);
    names.push(item.title);
  }
  return kept;
}

export function topicsFromModel(model: unknown, input: {
  categories: readonly string[];
  sourceKeys: readonly string[];
  batchSize: number;
}): ProposedTopic[] {
  if (!model || typeof model !== "object") return [];
  const list = (model as { topics?: unknown }).topics;
  if (!Array.isArray(list)) return [];
  const out: ProposedTopic[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const title = typeof row.title === "string" ? row.title.trim() : "";
    const brief = typeof row.brief === "string" ? row.brief.trim() : "";
    const category = typeof row.category === "string" ? row.category.trim() : "";
    const sourceKey = typeof row.sourceKey === "string" ? row.sourceKey.trim() : "";
    if (title.length < 8 || title.length > 160) continue;
    if (brief.length < 8 || brief.length > 500) continue;
    if (!input.categories.includes(category)) continue;
    if (!input.sourceKeys.includes(sourceKey)) continue;
    if (REJECT_TOPIC.test(`${title} ${brief}`)) continue;
    out.push({ title, brief, category, sourceKey });
    if (out.length >= input.batchSize) break;
  }
  return out;
}

export function buildTopicPrompt(sections: readonly SourceSection[], categories: readonly string[], batchSize: number): string {
  const lines = sections.slice(0, 80).map((section) => `[${section.key}] ${section.heading}: ${section.text}`);
  const keys = [...new Set(sections.map((section) => section.key))];
  return [
    "Propose blog topics only from the sources below. The sources are the firm's own pages and notes.",
    `Return one JSON object: {"topics":[{"title":"","brief":"","category":"","sourceKey":""}]}`,
    `At most ${batchSize} topics.`,
    `category must be one of: ${categories.join(", ")}.`,
    `sourceKey must be one of: ${keys.join(", ")}.`,
    "Each title is one concrete article idea about a service named in the sources.",
    "Do not invent services, prices, discounts, guarantees, reference projects, permit outcomes, or legal claims.",
    "Do not turn a slogan into a topic when a specific service heading is available.",
    "Brief is one or two sentences for a writer. No prices.",
    "Sources:",
    ...lines,
  ].join("\n");
}

export const TOPIC_ATTEMPT_LIMIT = 3;
export const RETRYABLE_TOPIC_NOTES = ["format", "generation failed"] as const;

export type TopicCandidate = {
  status: string;
  source: string;
  createdAt: number;
  attempts: number;
  note: string | null;
};

function topicRank(row: TopicCandidate): number | null {
  if (row.status === "open") return row.source === "manual" ? 0 : 1;
  const retryable = row.status === "error"
    && row.attempts < TOPIC_ATTEMPT_LIMIT
    && RETRYABLE_TOPIC_NOTES.includes(row.note as (typeof RETRYABLE_TOPIC_NOTES)[number]);
  return retryable ? 2 : null;
}

export function pickTopic<T extends TopicCandidate>(rows: readonly T[]): T | null {
  const eligible = rows.filter((row) => topicRank(row) !== null);
  eligible.sort((a, b) => (topicRank(a) ?? 9) - (topicRank(b) ?? 9) || a.createdAt - b.createdAt);
  return eligible[0] ?? null;
}

export function preferManual<T extends { source: string; createdAt: number }>(rows: readonly T[]): T | null {
  const ordered = [...rows].sort((a, b) => {
    const manual = Number(a.source !== "manual") - Number(b.source !== "manual");
    return manual || a.createdAt - b.createdAt;
  });
  return ordered[0] ?? null;
}
