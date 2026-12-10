import { hostsFromSite } from "./caption-gate";
import { withImageContext } from "./content-gen";
import { buildReelCaptions, gateReelCaption } from "./reels-gate";
import { voiceMode } from "./reels-voice";

export type ReelScene = {
  index: number;
  seconds: number;
  overlay: string;
  visual: { kind: "ai_still"; prompt: string } | { kind: "stock"; query: string };
};

export type ReelScenePlan = {
  durationMin: number;
  durationMax: number;
  maxAiStills: number;
  scenes: ReelScene[];
};

export const SCRIPT_MAX_CHARS = 600; // DB-Grenze (Migration 0028); der Worker kürzt für die Sprechdauer selbst.

const SENTENCE_END = /(?<=[.!?…])\s+/;
const CLAUSE_END = /(?<=[,;:])\s+/;
const AI_FOOTER = /^(written by ai|r[ée]dig[ée] par une ia)\b/i;

function plainText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sentencesOf(text: string): string[] {
  return plainText(text).split(SENTENCE_END).map((part) => part.trim()).filter(Boolean);
}

function clausesOf(sentence: string): string[] {
  return sentence.split(CLAUSE_END).map((part) => part.trim()).filter(Boolean);
}

function endSentence(text: string): string {
  const t = text.replace(/[\s,;:]+$/, "");
  return /[.!?…]$/.test(t) ? t : `${t}.`;
}

function normSentence(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// Gesprochener Text: Titel, Auszug, weitere Sätze aus dem Artikeltext, am Ende der Markenschluss.
// Gefüllt bis maxChars an Satz- bzw. Teilsatzgrenzen (Firmin 10.12.2026: Sprache ca. 50 % des Videos).
export function spokenLine(hook: string, brandClose: string, body = "", maxChars = SCRIPT_MAX_CHARS): string {
  const tail = brandClose.replace(/\s+/g, " ").trim();
  const seen = new Set<string>();
  const kept: string[] = [];
  const total = (extra: string[]) => `${[...kept, ...extra].join(" ")}${tail ? " " : ""}${tail}`.length;
  for (const part of [endSentence(hook), body]) {
    for (const sentence of sentencesOf(part)) {
      if (AI_FOOTER.test(sentence)) continue;
      const key = normSentence(sentence);
      if (!key || seen.has(key)) continue;
      const full = endSentence(sentence);
      if (total([full]) <= maxChars) {
        kept.push(full);
        seen.add(key);
        continue;
      }
      const acc: string[] = [];
      for (const clause of clausesOf(sentence)) {
        if (total([endSentence([...acc, clause].join(" "))]) <= maxChars) acc.push(clause);
        else break;
      }
      if (acc.length > 0 && acc.join(" ").length >= 40) {
        kept.push(endSentence(acc.join(" ")));
        seen.add(key);
      }
    }
  }
  return `${kept.join(" ")}${tail ? " " : ""}${tail}`.trim();
}

export function composeReel(input: {
  lang: "en" | "fr";
  title: string;
  slug: string;
  siteUrl: string;
  authorName: string;
  authorUrl: string | null;
  authorRole: string | null;
  brandClose: string;
  linkPhrase: string;
  hashtags: readonly string[];
  shortsTag: string;
  platforms: readonly string[];
  bannedWords: readonly string[];
  overlays: readonly string[];
  stockQueries: readonly string[];
  sceneCount: number;
  maxAiStills: number;
  durationMin: number;
  durationMax: number;
  cta: string;
  notices: { clone?: string; generic: string };
  articleText?: string;
  bodyText?: string;
  imageContext?: string;
}): {
  voiceMode: "clone_salomon" | "generic_tts";
  script: string;
  scenes: ReelScenePlan;
  captions: Record<string, string>;
  status: "planned" | "rejected";
  gate: { ok: true } | { ok: false; reasons: string[] };
  authorName: string;
  authorUrl: string | null;
  authorRole: string | null;
} {
  const mode = voiceMode(input.authorName, input.lang);
  const notice = mode === "clone_salomon" ? (input.notices.clone ?? "") : input.notices.generic;
  const articleUrl = `${input.siteUrl.replace(/\/$/, "")}/blog/${input.slug}?lang=${input.lang}`;
  const captions = buildReelCaptions({
    lang: input.lang,
    voiceMode: mode,
    title: input.title,
    articleUrl,
    notices: input.notices,
    linkPhrase: input.linkPhrase,
    hashtags: input.hashtags,
    shortsTag: input.shortsTag,
    platforms: input.platforms,
  });
  const reasons: string[] = [];
  const hosts = hostsFromSite(input.siteUrl);
  for (const platform of input.platforms) {
    const result = gateReelCaption({
      platform,
      lang: input.lang,
      caption: captions[platform] ?? "",
      aiNotice: notice,
      bannedWords: input.bannedWords,
      ownHosts: hosts,
      articleUrl,
      linkPhrase: input.linkPhrase,
      recentCaptions: [],
    });
    if (!result.ok) for (const reason of result.reasons) reasons.push(`${platform}:${reason}`);
  }
  const article = (input.articleText ?? "").replace(/\s+/g, " ").trim();
  const hook = article ? `${input.title.trim()}. ${article}` : input.title;
  const script = spokenLine(hook, input.brandClose, input.bodyText ?? "");
  if (!script || script.length > SCRIPT_MAX_CHARS) reasons.push("script");
  const count = Math.max(1, input.sceneCount);
  const aiCount = mode && input.maxAiStills > 0 ? 1 : 0;
  const target = Math.min(input.durationMax, Math.max(input.durationMin, Math.round((input.durationMin + input.durationMax) / 2)));
  const base = Math.floor(target / count);
  let extra = target - base * count;
  const scenes: ReelScene[] = [];
  for (let i = 0; i < count; i += 1) {
    const seconds = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    const overlay = (input.overlays[i] ?? input.cta).trim();
    const visual = i < aiCount
      ? { kind: "ai_still" as const, prompt: withImageContext(`Daylight construction still, no text, no logos. ${input.title.trim().slice(0, 80)}`, input.imageContext ?? "") }
      : { kind: "stock" as const, query: input.stockQueries[(i - aiCount) % Math.max(1, input.stockQueries.length)] ?? "house construction" };
    scenes.push({ index: i + 1, seconds, overlay, visual });
  }
  const gate = reasons.length ? { ok: false as const, reasons } : { ok: true as const };
  return {
    voiceMode: mode,
    script,
    scenes: { durationMin: input.durationMin, durationMax: input.durationMax, maxAiStills: aiCount, scenes },
    captions,
    status: gate.ok ? "planned" : "rejected",
    gate,
    authorName: input.authorName.trim(),
    authorUrl: input.authorUrl,
    authorRole: input.authorRole,
  };
}
