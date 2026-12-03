import type { Author } from "./authors";
import { readTenantFile } from "./bundled-tenant";
import { LINK_POLICIES, type LinkPolicy } from "./caption-gate";
import { isPlatform, PLATFORM_ENV, PLATFORMS, type Platform } from "./social-env";

export type SocialCategory = { slug: string; en: string; fr: string };

export type PlatformConfig = {
  handle: string;
  flagEnv: string;
  requiredEnv: string[];
  optionalEnv: string[];
};

export type SocialConfig = {
  enabledPlatforms: Platform[];
  languages: ["en", "fr"];
  tone: string;
  hashtags: string[];
  categories: SocialCategory[];
  linkPolicy: LinkPolicy;
  authors: Author[];
  aiNotice: { en: string; fr: string };
  aiNoticeReview: string;
  authorNote: string;
  timezone: "Europe/Berlin";
  blogSlot: string;
  postingSlots: string[];
  imageContext: string;
  bannedWords: string[];
  platforms: Record<Platform, PlatformConfig>;
  topicSource: { mode: "site"; pages: string[]; batchSize: number; minOpen: number };
};

const cache = new Map<string, SocialConfig>();
const MAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE = /\+\d{7,}/;

function fail(path: string, message: string): never {
  throw new Error(`Social-Konfiguration ${path}: ${message}`);
}

function text(value: unknown, path: string, field: string, min: number, max: number): string {
  if (typeof value !== "string") fail(path, `${field} fehlt`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) fail(path, `${field} hat die falsche Länge`);
  if (MAIL.test(trimmed) || PHONE.test(trimmed)) fail(path, `${field} enthält Kontaktdaten`);
  return trimmed;
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const items = new Set(right);
  return left.every((item) => items.has(item));
}

export function loadSocialConfig(id: string, cwd = process.cwd()): SocialConfig {
  const known = cache.get(id);
  if (known) return known;
  const path = `tenants/${id}/social.json`;
  let raw: Record<string, unknown>;
  try {
    raw = readTenantFile(id, "social.json", cwd) as Record<string, unknown>;
  } catch {
    fail(path, "Datei fehlt");
  }

  const enabledRaw = raw.enabledPlatforms;
  if (!Array.isArray(enabledRaw) || enabledRaw.some((item) => typeof item !== "string" || !isPlatform(item))) {
    fail(path, "enabledPlatforms");
  }
  const enabledPlatforms = enabledRaw as Platform[];
  if (new Set(enabledPlatforms).size !== enabledPlatforms.length) fail(path, "enabledPlatforms doppelt");

  const languages = raw.languages;
  if (!Array.isArray(languages) || languages.length !== 2 || languages[0] !== "en" || languages[1] !== "fr") {
    fail(path, "languages müssen en, fr sein");
  }

  const categoriesRaw = raw.categories;
  if (!Array.isArray(categoriesRaw) || !categoriesRaw.length) fail(path, "categories fehlen");
  const categories: SocialCategory[] = categoriesRaw.map((item, index) => {
    if (!item || typeof item !== "object") fail(path, `category ${index}`);
    const row = item as Record<string, unknown>;
    const slug = text(row.slug, path, "category.slug", 2, 40);
    if (!/^[a-z0-9-]+$/.test(slug)) fail(path, "category.slug");
    return { slug, en: text(row.en, path, "category.en", 2, 60), fr: text(row.fr, path, "category.fr", 2, 60) };
  });

  const hashtagsRaw = raw.hashtags;
  if (!Array.isArray(hashtagsRaw)) fail(path, "hashtags");
  const hashtags = hashtagsRaw.map((item, index) => {
    const tag = text(item, path, `hashtag ${index}`, 2, 40);
    if (!/^#[\p{L}\p{N}_]+$/u.test(tag)) fail(path, "hashtag");
    return tag;
  });

  const authorsRaw = raw.authors;
  if (!Array.isArray(authorsRaw) || authorsRaw.length < 2) fail(path, "authors");
  const authors: Author[] = authorsRaw.map((item, index) => {
    if (!item || typeof item !== "object") fail(path, `author ${index}`);
    const row = item as Record<string, unknown>;
    const name = text(row.name, path, "author.name", 2, 80);
    let url: string | null = null;
    if (row.url != null) {
      url = text(row.url, path, "author.url", 8, 200);
      let parsed: URL;
      try { parsed = new URL(url); } catch { fail(path, "author.url"); }
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search) fail(path, "author.url");
    }
    const role = row.role == null ? null : text(row.role, path, "author.role", 2, 80);
    return { name, url, role };
  });
  if (new Set(authors.map((author) => author.name)).size !== authors.length) fail(path, "author names");

  const noticeRaw = raw.aiNotice;
  if (!noticeRaw || typeof noticeRaw !== "object") fail(path, "aiNotice");
  const notice = noticeRaw as Record<string, unknown>;
  const aiNotice = {
    en: text(notice.en, path, "aiNotice.en", 8, 120),
    fr: text(notice.fr, path, "aiNotice.fr", 8, 120),
  };
  if (!aiNotice.en.includes("{author}") || !aiNotice.fr.includes("{author}")) fail(path, "aiNotice muss {author} enthalten");
  const aiNoticeReview = text(raw.aiNoticeReview, path, "aiNoticeReview", 8, 80);
  const approved = /^approved \d{4}-\d{2}-\d{2}$/.test(aiNoticeReview);
  if (!approved && !aiNoticeReview.includes("TODO_OWNER_REVIEW")) {
    fail(path, "aiNoticeReview muss TODO_OWNER_REVIEW oder approved JJJJ-MM-TT tragen");
  }
  const authorNote = text(raw.authorNote, path, "authorNote", 8, 240);
  const authorConfirmed = /^confirmed \d{4}-\d{2}-\d{2}$/.test(authorNote);
  if (!authorConfirmed && !authorNote.includes("TODO_OWNER_CONFIRM")) {
    fail(path, "authorNote muss TODO_OWNER_CONFIRM oder confirmed JJJJ-MM-TT tragen");
  }

  const policy = raw.linkPolicy;
  if (typeof policy !== "string" || !LINK_POLICIES.includes(policy as LinkPolicy)) fail(path, "linkPolicy");

  if (raw.timezone !== "Europe/Berlin") fail(path, "timezone muss Europe/Berlin sein");
  const blogSlot = text(raw.blogSlot, path, "blogSlot", 5, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(blogSlot)) fail(path, "blogSlot");
  const imageContext = text(raw.imageContext, path, "imageContext", 40, 400);
  const slotsRaw = raw.postingSlots;
  if (!Array.isArray(slotsRaw) || !slotsRaw.length) fail(path, "postingSlots");
  const postingSlots = slotsRaw.map((slot, index) => {
    const value = text(slot, path, `slot ${index}`, 5, 5);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) fail(path, "postingSlots");
    return value;
  });
  if (new Set(postingSlots).size !== postingSlots.length) fail(path, "postingSlots doppelt");

  const bannedRaw = raw.bannedWords;
  if (!Array.isArray(bannedRaw)) fail(path, "bannedWords");
  const bannedWords = bannedRaw.map((item, index) => text(item, path, `banned ${index}`, 3, 40));

  const platformsRaw = raw.platforms;
  if (!platformsRaw || typeof platformsRaw !== "object") fail(path, "platforms");
  const platforms = {} as Record<Platform, PlatformConfig>;
  for (const platform of PLATFORMS) {
    const row = (platformsRaw as Record<string, unknown>)[platform];
    if (!row || typeof row !== "object") fail(path, platform);
    const item = row as Record<string, unknown>;
    const handle = text(item.handle, path, `${platform}.handle`, 2, 64);
    if (/token|secret|password|api_key/i.test(handle)) fail(path, `${platform}.handle`);
    const flagEnv = text(item.flagEnv, path, `${platform}.flagEnv`, 8, 40);
    if (flagEnv !== PLATFORM_ENV[platform].flag) fail(path, `${platform}.flagEnv`);
    if (!Array.isArray(item.requiredEnv) || item.requiredEnv.some((name) => typeof name !== "string")) fail(path, `${platform}.requiredEnv`);
    const requiredEnv = item.requiredEnv as string[];
    if (!sameSet(requiredEnv, PLATFORM_ENV[platform].vars)) fail(path, `${platform}.requiredEnv`);
    if (!Array.isArray(item.optionalEnv) || item.optionalEnv.some((name) => typeof name !== "string")) fail(path, `${platform}.optionalEnv`);
    const optionalEnv = item.optionalEnv as string[];
    if (!sameSet(optionalEnv, PLATFORM_ENV[platform].optional)) fail(path, `${platform}.optionalEnv`);
    platforms[platform] = { handle, flagEnv, requiredEnv, optionalEnv };
  }

  const cfg: SocialConfig = {
    enabledPlatforms,
    languages: ["en", "fr"],
    tone: text(raw.tone, path, "tone", 20, 500),
    hashtags,
    categories,
    linkPolicy: policy as LinkPolicy,
    authors,
    aiNotice,
    aiNoticeReview,
    authorNote,
    timezone: "Europe/Berlin",
    blogSlot,
    postingSlots,
    imageContext,
    bannedWords,
    platforms,
    topicSource: readTopicSource(raw.topicSource, path),
  };
  cache.set(id, cfg);
  return cfg;
}

const DEFAULT_TOPIC_PAGES = ["index.html", "services.html", "about.html", "faq.html", "portfolio.html"];

function readTopicSource(raw: unknown, path: string): SocialConfig["topicSource"] {
  if (raw == null) return { mode: "site", pages: [...DEFAULT_TOPIC_PAGES], batchSize: 10, minOpen: 3 };
  if (typeof raw !== "object") fail(path, "topicSource");
  const row = raw as Record<string, unknown>;
  if (row.mode !== "site") fail(path, "topicSource.mode");
  let pages = [...DEFAULT_TOPIC_PAGES];
  if (row.pages != null) {
    if (!Array.isArray(row.pages)) fail(path, "topicSource.pages");
    pages = row.pages.map((item, index) => {
      const name = text(item, path, `topicSource.pages ${index}`, 6, 40);
      if (!/^[a-z0-9-]+\.html$/.test(name)) fail(path, "topicSource.pages");
      return name;
    });
  }
  const batchSize = row.batchSize == null ? 10 : row.batchSize;
  const minOpen = row.minOpen == null ? 3 : row.minOpen;
  if (typeof batchSize !== "number" || !Number.isInteger(batchSize) || batchSize < 1 || batchSize > 30) fail(path, "batchSize");
  if (typeof minOpen !== "number" || !Number.isInteger(minOpen) || minOpen < 1 || minOpen > 20) fail(path, "minOpen");
  return { mode: "site", pages, batchSize, minOpen };
}
