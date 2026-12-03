import { isPlatform, isSocialLang, type Platform } from "./social-env";

// Öffentliche Obergrenzen. Ein Verstoß sperrt den Beitrag. Im Zweifel abgelehnt.
export const LIMITS: Record<Platform, { maxChars: number; maxHashtags: number }> = {
  facebook: { maxChars: 5000, maxHashtags: 10 },
  instagram: { maxChars: 2200, maxHashtags: 30 },
  youtube: { maxChars: 5000, maxHashtags: 15 },
  linkedin: { maxChars: 3000, maxHashtags: 5 },
  tiktok: { maxChars: 2200, maxHashtags: 5 },
  // Titel und Beschreibung getrennt. maxChars hält Titelzeile plus Beschreibung zusammen.
  pinterest: { maxChars: 620, maxHashtags: 20 },
};

export const PINTEREST_TITLE_MAX = 100;
export const PINTEREST_DESCRIPTION_MAX = 500;

// Erste Zeile ist der Pin-Titel, der Rest die Beschreibung.
export function pinterestParts(caption: string): { title: string; description: string } {
  const normalized = caption.replace(/\r\n/g, "\n").trim();
  const splitAt = normalized.indexOf("\n");
  if (splitAt < 0) return { title: normalized, description: normalized };
  return {
    title: normalized.slice(0, splitAt).trim(),
    description: normalized.slice(splitAt + 1).trim(),
  };
}

export const LINK_POLICIES = ["none", "own-site", "allow"] as const;
export type LinkPolicy = (typeof LINK_POLICIES)[number];

export type GateResult = { ok: true } | { ok: false; reasons: string[] };

const PRICE = [
  /(?:\$|€|£)\s?\d/,
  /\b\d[\d\s.,]{0,12}\s?(?:€|\$|£|xaf|fcfa|cfa|usd|eur)\b/i,
  /\b(?:price|prices|pricing|priced|cost|costs|costing|tarif|tarifs|discount|discounts|cheap|cheaper)\b/i,
  /\b(?:prix|remise|remises|gratuit|gratuite|gratuits|gratuite?s?)\b/i,
  /\bco[uû]te?(?:r|s|nt|nt)?\b/i,
  /\bpas cher\b/i,
  /\bbon march[eé]\b/i,
  /\bfor free\b/i,
];

const MEDICAL = [
  /\bheal(?:ing|s|ed)?\b/i,
  /\bcures?\b/i,
  /\bcured\b/i,
  /\btherap(?:y|ies|eutic)\b/i,
  /\bmedical\b/i,
  /\bmedicines?\b/i,
  /\bm[eé]dicaments?\b/i,
  /\bgu[eé]ri(?:r|son|t|e|es)?\b/i,
  /\bmiracle\b/i,
  /\bdiagnos(?:e|is|tic|tics)?\b/i,
  /\bprescriptions?\b/i,
  /\bclinically\b/i,
  /\bdiseases?\b/i,
  /\bcancers?\b/i,
  /\bdiabetes\b/i,
  /\billness(?:es)?\b/i,
];

const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/gi;
const WWW_RE = /\bwww\.[^\s<>"')\]]+/gi;
const HASHTAG_RE = /#[\p{L}\p{N}_]+/gu;

function limitsFor(platform: string): { maxChars: number; maxHashtags: number } {
  if (isPlatform(platform)) return LIMITS[platform];
  const values = Object.values(LIMITS);
  return {
    maxChars: Math.min(...values.map((item) => item.maxChars)),
    maxHashtags: Math.min(...values.map((item) => item.maxHashtags)),
  };
}

export function withNotice(text: string, notice: string): string {
  const body = text.trim();
  if (!notice) return body;
  if (body.includes(notice)) return body;
  return `${body}\n\n${notice}`;
}

// {author} wird durch den Namen ersetzt, den die Rotation diesem Beitrag zugewiesen hat.
// Ein leerer Name oder ein übrig gebliebenes Platzhalterzeichen ergibt einen leeren Hinweis, und das Tor lehnt ab.
export function noticeForAuthor(template: string, authorName: string): string {
  const name = authorName.trim();
  if (!name) return "";
  if (/[\r\n]/.test(name) || name.includes("{") || name.includes("}")) return "";
  const notice = template.replaceAll("{author}", name).trim();
  if (!notice || notice.includes("{author}")) return "";
  return notice;
}

export function applyAuthorNotice(text: string, template: string, authorName: string): string {
  const notice = noticeForAuthor(template, authorName);
  let body = text ?? "";
  const raw = template.trim();
  if (raw.includes("{author}")) body = body.split(raw).join(" ");
  return withNotice(body, notice);
}

export function normalizeCaption(caption: string, notice: string): string {
  let text = caption.toLowerCase();
  if (notice) text = text.split(notice.toLowerCase()).join(" ");
  text = text.replace(/https?:\/\/\S+/g, " ");
  text = text.replace(/#[\p{L}\p{N}_]+/gu, " ");
  text = text.replace(/[^\p{L}\p{N}\s]+/gu, " ");
  return text.replace(/\s+/g, " ").trim();
}

function tokens(text: string): Set<string> {
  return new Set(text.split(" ").filter((word) => word.length > 2));
}

function similar(left: string, right: string): boolean {
  if (!left || !right) return false;
  if (left === right) return true;
  const a = tokens(left);
  const b = tokens(right);
  if (!a.size || !b.size) return false;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  const score = shared / (a.size + b.size - shared);
  return score >= 0.92;
}

function hostOf(raw: string): string | null {
  try {
    const withScheme = raw.startsWith("www.") ? `https://${raw}` : raw;
    return new URL(withScheme).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
}

function ownHost(hostname: string, ownHosts: readonly string[]): boolean {
  const host = hostname.replace(/^www\./, "");
  return ownHosts.some((item) => item.replace(/^www\./, "").toLowerCase() === host);
}

export function hostsFromSite(siteUrl: string): string[] {
  try {
    const host = new URL(siteUrl).hostname.toLowerCase();
    const bare = host.startsWith("www.") ? host.slice(4) : host;
    return [bare, `www.${bare}`];
  } catch {
    return [];
  }
}

function push(reasons: string[], code: string) {
  if (!reasons.includes(code)) reasons.push(code);
}

export function gateCaption(input: {
  platform: string;
  lang: string;
  caption: string;
  aiNotice: string;
  bannedWords: readonly string[];
  linkPolicy: string;
  ownHosts: readonly string[];
  recentCaptions: readonly string[];
}): GateResult {
  const reasons: string[] = [];
  const caption = input.caption ?? "";
  const notice = (input.aiNotice ?? "").trim();
  const limits = limitsFor(input.platform);

  if (!isPlatform(input.platform)) push(reasons, "platform");
  if (!isSocialLang(input.lang)) push(reasons, "language");
  if (!caption.trim()) push(reasons, "empty");
  if (!notice) push(reasons, "notice");
  else if (caption.trim() && !caption.includes(notice)) push(reasons, "notice");
  if (caption.includes("{author}")) push(reasons, "notice");
  if (caption.trim() && notice && caption.trim().length < notice.length + 20) push(reasons, "thin");
  if (input.platform === "pinterest" && caption.trim()) {
    const parts = pinterestParts(caption);
    if (!parts.title || parts.title.length > PINTEREST_TITLE_MAX) push(reasons, "title");
    if (parts.description.length > PINTEREST_DESCRIPTION_MAX) push(reasons, "length");
  }
  if (caption.length > limits.maxChars) push(reasons, "length");

  const hashtags = caption.match(HASHTAG_RE) ?? [];
  if (hashtags.length > limits.maxHashtags) push(reasons, "hashtags");

  const links = [...(caption.match(URL_RE) ?? []), ...(caption.match(WWW_RE) ?? [])];
  const policy = input.linkPolicy;
  if (!LINK_POLICIES.includes(policy as LinkPolicy)) push(reasons, "link-policy");
  else if (policy === "none" && links.length) push(reasons, "link-blocked");
  else if (policy === "own-site" || policy === "allow") {
    if (policy === "own-site" && links.length && !input.ownHosts.length) push(reasons, "link-policy");
    for (const link of links) {
      const host = hostOf(link);
      if (!host) push(reasons, "link-unsafe");
      else if (policy === "allow" && !link.toLowerCase().startsWith("https://") && !link.toLowerCase().startsWith("www.")) {
        push(reasons, "link-unsafe");
      } else if (policy === "own-site" && !ownHost(host, input.ownHosts)) push(reasons, "link-offsite");
    }
  }

  if (PRICE.some((pattern) => pattern.test(caption))) push(reasons, "price");
  if (MEDICAL.some((pattern) => pattern.test(caption))) push(reasons, "medical");
  const lower = caption.toLowerCase();
  for (const word of input.bannedWords) {
    const banned = word.trim().toLowerCase();
    if (banned.length >= 3 && lower.includes(banned)) push(reasons, "banned");
  }

  const normalized = normalizeCaption(caption, notice);
  for (const recent of input.recentCaptions) {
    if (similar(normalized, normalizeCaption(recent, notice))) {
      push(reasons, "duplicate");
      break;
    }
  }

  return reasons.length ? { ok: false, reasons } : { ok: true };
}

// Dieselbe Sperre für Blogtexte, ohne Plattformlänge und ohne Duplikat gegen Social-Posts.
export function gateArticle(input: {
  lang: string;
  text: string;
  aiNotice: string;
  bannedWords: readonly string[];
  linkPolicy: string;
  ownHosts: readonly string[];
}): GateResult {
  const result = gateCaption({
    platform: "facebook",
    lang: input.lang,
    caption: input.text,
    aiNotice: input.aiNotice,
    bannedWords: input.bannedWords,
    linkPolicy: input.linkPolicy,
    ownHosts: input.ownHosts,
    recentCaptions: [],
  });
  if (input.text.length > 20000) {
    if (result.ok) return { ok: false, reasons: ["length"] };
    if (!result.reasons.includes("length")) result.reasons.push("length");
  }
  if (!result.ok) {
    result.reasons = result.reasons.filter((reason) => reason !== "platform" && reason !== "hashtags" && reason !== "thin");
    if ((input.text.match(HASHTAG_RE) ?? []).length > 15) result.reasons.push("hashtags");
    if (!result.reasons.length) return { ok: true };
  }
  return result;
}
