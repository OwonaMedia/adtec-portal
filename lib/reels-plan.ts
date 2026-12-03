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

export function spokenLine(hook: string, brandClose: string): string {
  const tail = brandClose.replace(/\s+/g, " ").trim();
  const head = hook.replace(/\s+/g, " ").trim();
  const joiner = /[.!?…]$/.test(head) ? " " : ". ";
  const line = `${head}${joiner}${tail}`.trim();
  if (line.length <= 160) return line;
  const room = 160 - tail.length - joiner.length - 1;
  if (room < 8) return (tail || head).slice(0, 160);
  return `${head.slice(0, room).trimEnd()}…${joiner}${tail}`.trim().slice(0, 160);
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
  const script = spokenLine(hook, input.brandClose);
  if (!script || script.length > 160) reasons.push("script");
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
