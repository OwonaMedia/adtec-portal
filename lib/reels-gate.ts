import { gateCaption, type GateResult } from "./caption-gate";

export const REEL_PLATFORMS = ["facebook", "instagram", "youtube", "tiktok"] as const;
export type ReelPlatform = (typeof REEL_PLATFORMS)[number];

const HASHTAG_RE = /#[\p{L}\p{N}_]+/gu;
const REEL_HASHTAGS = 5;

export function isReelPlatform(value: string): value is ReelPlatform {
  return (REEL_PLATFORMS as readonly string[]).includes(value);
}

function push(reasons: string[], code: string) {
  if (!reasons.includes(code)) reasons.push(code);
}

function tagLine(hashtags: readonly string[], shortsTag: string, youtube: boolean): string {
  const topic = hashtags.filter((tag) => tag.toLowerCase() !== shortsTag.toLowerCase());
  const picked = topic.slice(0, youtube ? REEL_HASHTAGS - 1 : REEL_HASHTAGS);
  return (youtube ? [...picked, shortsTag] : picked).join(" ");
}

export function buildReelCaptions(input: {
  lang: string;
  voiceMode: "clone_salomon" | "generic_tts";
  title: string;
  articleUrl: string;
  notices: { clone?: string; generic: string };
  linkPhrase: string;
  hashtags: readonly string[];
  shortsTag: string;
  platforms: readonly string[];
}): Record<string, string> {
  const notice = input.voiceMode === "clone_salomon" ? (input.notices.clone ?? "") : input.notices.generic;
  const title = input.title.trim();
  const out: Record<string, string> = {};
  for (const platform of input.platforms) {
    const youtube = platform === "youtube";
    const quiet = platform === "instagram" || platform === "tiktok";
    const ending = quiet ? input.linkPhrase : input.articleUrl;
    out[platform] = `${title}\n\n${ending}\n\n${tagLine(input.hashtags, input.shortsTag, youtube)}\n\n${notice}`;
  }
  return out;
}

export function gateReelCaption(input: {
  platform: string;
  lang: string;
  caption: string;
  aiNotice: string;
  bannedWords: readonly string[];
  ownHosts: readonly string[];
  articleUrl: string;
  linkPhrase: string;
  recentCaptions: readonly string[];
}): GateResult {
  const reasons: string[] = [];
  const caption = input.caption ?? "";
  if (!isReelPlatform(input.platform)) push(reasons, "platform");
  const quiet = input.platform === "instagram" || input.platform === "tiktok";
  const linked = input.platform === "facebook" || input.platform === "youtube";
  const base = gateCaption({
    platform: isReelPlatform(input.platform) ? input.platform : "facebook",
    lang: input.lang,
    caption,
    aiNotice: input.aiNotice,
    bannedWords: input.bannedWords,
    linkPolicy: quiet ? "none" : linked ? "own-site" : "none",
    ownHosts: input.ownHosts,
    recentCaptions: input.recentCaptions,
  });
  if (!base.ok) for (const reason of base.reasons) push(reasons, reason);
  if ((caption.match(HASHTAG_RE) ?? []).length > REEL_HASHTAGS) push(reasons, "hashtags");
  if (quiet && input.linkPhrase && !caption.includes(input.linkPhrase)) push(reasons, "link-in-bio");
  if (linked && input.articleUrl && !caption.includes(input.articleUrl)) push(reasons, "link");
  if (input.platform === "youtube" && !caption.includes("#shorts")) push(reasons, "shorts");
  return reasons.length ? { ok: false, reasons } : { ok: true };
}
