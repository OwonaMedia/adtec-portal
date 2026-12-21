import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FetchLike } from "./social-adapters";

// Live-Hashtag-Lookup fuer den Blog-Pfad - TS-Port des Worker-Moduls
// workers/tenant-reels/tenant_reels/hashtag_lookup.py (gleiche Regeln,
// gleiche Quellen-/Grund-Taxonomie, damit Lauf-Protokolle aller Systeme
// gleich lesen). Ersetzt NUR die Hashtag-Zeile einer Caption (die Zeile,
// die nur aus #-Tokens besteht) durch ein frischeres, themenpassendes
// Set aus Live-Providern. Alle anderen Zeilen - Titel, Link-Zeile und
// der KI-Hinweis - bleiben byte-identisch.
//
// Fallback-Reihenfolge (dokumentiert, nicht still aendern):
//   1. frischer Cache-Eintrag (<= 24 h) - der Cache speichert nur
//      Ergebnisse eines frueheren LIVE-Lookups, ein Cache-Treffer ist
//      also das Live-Ergebnis von gestern, keine statische Liste;
//   2. Live-Provider (YouTube Data API);
//   3. die unveraenderte Original-Caption (source="static").
//
// Jeder Treffer traegt neben der "source" einen "reason", damit ein
// Lauf-Protokoll zeigt, WARUM eine Caption statisch blieb (kein Provider
// konfiguriert, Provider-Fehler, keine Kandidaten, alle gefiltert).
// Provider-Fehler werden nur mit dem Ausnahme-NAMEN protokolliert, nie
// mit der Meldung: Provider-URLs enthalten den API-Key, eine
// Fehlermeldung koennte ihn in Logs/Ergebnisse lecken.
//
// HART: Kein Fehler des Lookups wirft je in den Lauf - Posting/Queueing
// darf nie am Hashtag-Lookup scheitern (Fallback = Original-Caption).

export type HashtagSource = "youtube" | "cache" | "static";
export type HashtagReason =
  | "ok"
  | "cache_hit"
  | "no_provider"
  | "provider_error"
  | "no_candidates"
  | "all_filtered"
  | "lookup_error";

export type HashtagInfo = {
  tags: string[];
  source: HashtagSource;
  reason: HashtagReason;
  providerErrors?: string[];
};

// Ziel-Anzahlen je Kanal (die harten Obergrenzen prueft caption-gate).
// YouTube bekommt "#shorts" obendrauf, also hoechstens 5 Tags gesamt.
export const CHANNEL_LIMITS: Record<string, number> = {
  facebook: 3,
  instagram: 5,
  tiktok: 5,
  youtube: 4,
  linkedin: 3,
  pinterest: 10,
};
const DEFAULT_LIMIT = 5;
const YOUTUBE_EXTRA_TAG = "#shorts";
export const CACHE_TTL_SECONDS = 24 * 3600;
const PROVIDER_TIMEOUT_MS = 3000;

const BLOCKED_TAGS = new Set([
  "#fyp", "#foryou", "#foryoupage", "#viral", "#viralvideo", "#trending",
  "#follow4follow", "#f4f", "#followforfollow", "#followme", "#followback",
  "#like4like", "#l4l", "#likeforlike", "#likeforlikes", "#instagood",
  "#picoftheday", "#photooftheday", "#explorepage", "#reelsinstagram",
  "#spam", "#giveaway", "#crypto", "#forex",
]);

const HASHTAG_RE = /^#[\p{L}\p{N}_]+$/u;
const HASHTAG_TOKEN_RE = /#[\p{L}\p{N}_]+/gu;

const STOPWORDS = new Set([
  // EN
  "the", "and", "for", "with", "your", "yours", "you", "our", "ours",
  "this", "that", "from", "into", "how", "why", "what", "when", "will",
  "are", "was", "were", "has", "have", "had", "its", "it", "in", "on",
  "of", "to", "a", "an", "is", "at", "by", "or", "as", "be",
  // FR
  "les", "des", "une", "pour", "avec", "votre", "vos", "notre", "nos",
  "dans", "sur", "chez", "est", "sont", "plus", "mais", "qui", "que",
  "aux", "du", "de", "la", "le", "et", "en", "un", "au", "ce", "cette",
  "ces", "il", "elle", "nous", "vous", "ils", "elles", "pas", "par",
  "comme", "se", "sa", "ses", "son", "leur", "leurs",
]);

function slug(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, "-").replace(/^[-_]+|[-_]+$/g, "");
}

export function deriveTopicTerms(title: string, extra: readonly unknown[] = []): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  const add = (raw: unknown) => {
    for (const tok of String(raw ?? "").toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []) {
      if (tok.length >= 4 && !STOPWORDS.has(tok) && !seen.has(tok)) {
        seen.add(tok);
        terms.push(tok);
      }
    }
  };
  add(title ?? "");
  for (const item of extra) {
    if (Array.isArray(item)) for (const sub of item) add(sub);
    else add(item);
  }
  return terms.slice(0, 8);
}

export function extractCoreTags(caption: string): string[] {
  for (const line of (caption ?? "").split("\n")) {
    const toks = line.split(/\s+/).filter(Boolean);
    if (toks.length && toks.every((t) => t.startsWith("#"))) return [...toks];
  }
  return (caption ?? "").match(HASHTAG_TOKEN_RE) ?? [];
}

function isHashtagLine(line: string): boolean {
  const toks = line.split(/\s+/).filter(Boolean);
  return toks.length > 0 && toks.every((t) => t.startsWith("#"));
}

function matchesTopic(tag: string, terms: readonly string[]): boolean {
  const body = tag.replace(/^#+/, "").toLowerCase();
  if (!body) return false;
  return terms.some((term) => {
    const t = String(term).toLowerCase().replace(/^#+/, "");
    return t !== "" && (body.includes(t) || t.includes(body));
  });
}

export function filterCandidates(
  candidates: readonly unknown[],
  topicTerms: readonly string[],
  exclude: readonly string[] = [],
): string[] {
  const out: string[] = [];
  const seen = new Set(exclude.map((t) => t.toLowerCase()));
  for (const raw of candidates ?? []) {
    const tag = String(raw).trim();
    const low = tag.toLowerCase();
    if (BLOCKED_TAGS.has(low) || seen.has(low)) continue;
    if (!HASHTAG_RE.test(tag)) continue;
    if (!matchesTopic(tag, topicTerms)) continue;
    seen.add(low);
    out.push(tag);
  }
  return out;
}

type CacheEntry = { ts: number; tags: string[]; source: string };

export interface HashtagCacheLike {
  get(key: string, now: Date): CacheEntry | null;
  put(key: string, tags: readonly string[], source: string, now: Date): void;
}

export function cacheKey(lang: string, topicTerms: readonly string[]): string {
  const s = topicTerms.map((t) => slug(t)).filter(Boolean).join("-");
  return `${(lang || "en").toLowerCase()}|${s || "default"}`;
}

// JSON-Datei-Cache (best effort): fehlende/korrupte Datei = leerer Cache,
// Lesen/Schreiben wirft nie.
export class HashtagFileCache implements HashtagCacheLike {
  constructor(private readonly path: string) {}

  static defaultPath(env: NodeJS.ProcessEnv = process.env): string {
    const configured = (env.HASHTAG_CACHE_FILE ?? "").trim();
    return configured || join(process.cwd(), ".hashtag_cache.json");
  }

  private load(): Record<string, CacheEntry> {
    try {
      const data = JSON.parse(readFileSync(this.path, "utf-8")) as unknown;
      return data && typeof data === "object" ? (data as Record<string, CacheEntry>) : {};
    } catch {
      return {};
    }
  }

  get(key: string, now: Date): CacheEntry | null {
    try {
      const entry = this.load()[key];
      if (!entry || typeof entry !== "object") return null;
      if (now.getTime() / 1000 - Number(entry.ts ?? 0) > CACHE_TTL_SECONDS) return null;
      if (!Array.isArray(entry.tags)) return null;
      return entry;
    } catch {
      return null;
    }
  }

  put(key: string, tags: readonly string[], source: string, now: Date): void {
    try {
      const data = this.load();
      data[key] = { ts: now.getTime() / 1000, tags: [...tags], source };
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(this.path, JSON.stringify(data), "utf-8");
    } catch {
      // Cache-Schreiben darf nie in den Lauf werfen.
    }
  }
}

// In-Memory-Cache fuer Tests und Einbettungen.
export class HashtagMemoryCache implements HashtagCacheLike {
  readonly store = new Map<string, CacheEntry>();
  get(key: string, now: Date): CacheEntry | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (now.getTime() / 1000 - entry.ts > CACHE_TTL_SECONDS) return null;
    return entry;
  }
  put(key: string, tags: readonly string[], source: string, now: Date): void {
    this.store.set(key, { ts: now.getTime() / 1000, tags: [...tags], source });
  }
}

export type HashtagProvider = {
  name: string;
  fn: (topicTerms: readonly string[], lang: string) => Promise<string[]>;
};

async function getJson(fetchFn: FetchLike, url: string): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const resp = await fetchFn(url, {
      headers: { "User-Agent": "tenant-blog-hashtag-lookup/1" },
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`http ${resp.status}`);
    return (await resp.json()) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

function toHashtag(text: string): string {
  const body = String(text).replace(/\s+/g, "").replace(/[^\p{L}\p{N}_]+/gu, "");
  return body ? `#${body}` : "";
}

// YouTube-Data-API-Provider: Suche (maxResults=5) zum Thema, dann die
// snippet.tags der Treffer als Kandidaten ("roof repair" -> "#roofrepair").
// Kein eigener Cache - die 24-h-Datei oben spart die Quota.
export function makeYouTubeProvider(apiKey: string, fetchFn: FetchLike): HashtagProvider {
  return {
    name: "youtube",
    fn: async (topicTerms, _lang) => {
      if (!apiKey || !topicTerms.length) return [];
      const q = new URLSearchParams({
        part: "snippet", type: "video", maxResults: "5",
        q: topicTerms.join(" "), key: apiKey,
      });
      const data = await getJson(fetchFn, `https://www.googleapis.com/youtube/v3/search?${q}`);
      const items = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
      const ids = items
        .map((it) => (it.id as Record<string, unknown> | undefined)?.videoId)
        .filter((v): v is string => typeof v === "string" && v !== "");
      if (!ids.length) return [];
      const q2 = new URLSearchParams({ part: "snippet", id: ids.join(","), key: apiKey });
      const videos = await getJson(fetchFn, `https://www.googleapis.com/youtube/v3/videos?${q2}`);
      const vids = Array.isArray(videos.items) ? (videos.items as Array<Record<string, unknown>>) : [];
      const out: string[] = [];
      for (const it of vids) {
        const tags = (it.snippet as Record<string, unknown> | undefined)?.tags;
        if (!Array.isArray(tags)) continue;
        for (const tag of tags) {
          const h = toHashtag(String(tag));
          if (h && !out.includes(h)) out.push(h);
        }
      }
      return out;
    },
  };
}

// Aktive Provider: YouTube nur mit gesetztem YOUTUBE_API_KEY in der
// Mandanten-App-Umgebung. Der Key wird von Firmin selbst eingetragen
// (nie ueber Chat/Repo); ohne Key meldet der Lookup ehrlich
// reason="no_provider" statt still statisch zu bleiben.
export function buildProviders(env: NodeJS.ProcessEnv, fetchFn: FetchLike): HashtagProvider[] {
  const key = (env.YOUTUBE_API_KEY ?? "").trim();
  return key ? [makeYouTubeProvider(key, fetchFn)] : [];
}

export type EnrichOptions = {
  providers: readonly HashtagProvider[];
  cache: HashtagCacheLike | null;
  now?: Date;
  lang?: string;
};

export async function enrichCaption(
  caption: string,
  platform: string,
  topicTerms: readonly string[],
  coreTags: readonly string[],
  opts: EnrichOptions,
): Promise<{ caption: string; info: HashtagInfo }> {
  const original = caption ?? "";
  const coreIn = coreTags.map((t) => String(t).trim()).filter(Boolean);
  try {
    return await enrich(original, platform, [...topicTerms], coreIn, opts);
  } catch {
    return { caption: original, info: { tags: coreIn, source: "static", reason: "lookup_error" } };
  }
}

async function enrich(
  caption: string,
  platform: string,
  topicTerms: string[],
  coreTags: string[],
  opts: EnrichOptions,
): Promise<{ caption: string; info: HashtagInfo }> {
  const now = opts.now ?? new Date();
  const lang = opts.lang ?? "en";
  const plat = (platform ?? "").toLowerCase();
  const limit = CHANNEL_LIMITS[plat] ?? DEFAULT_LIMIT;
  const isYt = plat === "youtube";
  const core = coreTags.filter((t) => !(isYt && t.toLowerCase() === YOUTUBE_EXTRA_TAG));

  const key = cacheKey(lang, topicTerms);
  let candidates: string[] = [];
  let source: HashtagSource = "static";
  let reason: HashtagReason | "" = "";
  const providerErrors: string[] = [];
  const entry = opts.cache?.get(key, now) ?? null;
  if (entry) {
    candidates = filterCandidates(entry.tags ?? [], topicTerms, core);
    if (candidates.length) {
      source = "cache";
      reason = "cache_hit";
    }
  }
  if (!candidates.length) {
    const providers = opts.providers ?? [];
    if (!providers.length) reason = "no_provider";
    let sawRaw = false;
    for (const provider of providers) {
      let raw: string[];
      try {
        raw = await provider.fn(topicTerms, lang);
      } catch (error) {
        // Nur der Ausnahme-NAME: die Meldung kann die URL samt Key enthalten.
        providerErrors.push(`${provider.name}:${error instanceof Error ? error.name : "Error"}`);
        continue;
      }
      if (raw?.length) sawRaw = true;
      const usable = filterCandidates(raw ?? [], topicTerms, core);
      if (usable.length) {
        candidates = usable;
        source = "youtube";
        reason = "ok";
        opts.cache?.put(key, usable, source, now);
        break;
      }
    }
    if (!candidates.length && !reason) {
      reason = sawRaw ? "all_filtered" : providerErrors.length ? "provider_error" : "no_candidates";
    }
  }
  if (!candidates.length) {
    const info: HashtagInfo = { tags: [...coreTags], source: "static", reason: reason || "no_candidates" };
    if (providerErrors.length) info.providerErrors = providerErrors;
    return { caption, info };
  }

  const final: string[] = [];
  const seen = new Set<string>();
  for (const tag of [...core, ...candidates]) {
    if (!seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      final.push(tag);
    }
    if (final.length >= limit) break;
  }
  const trimmed = final.slice(0, limit);
  if (isYt) trimmed.push(YOUTUBE_EXTRA_TAG);
  const info: HashtagInfo = { tags: trimmed, source, reason: reason as HashtagReason };

  const lines = caption.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    if (isHashtagLine(lines[i])) {
      lines[i] = trimmed.join(" ");
      return { caption: lines.join("\n"), info };
    }
  }
  const joined = trimmed.join(" ");
  return { caption: caption ? `${caption}${caption.endsWith("\n") ? "" : "\n\n"}${joined}` : joined, info };
}

export function cacheFileExists(path: string): boolean {
  return existsSync(path);
}
