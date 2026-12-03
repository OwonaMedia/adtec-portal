import { LIMITS } from "./caption-gate";
import type { SocialConfig } from "./social-config";
import { PLATFORMS, type Platform, type SocialLang } from "./social-env";
import type { FetchLike } from "./social-adapters";

export type GeneratedPost = {
  title: string;
  excerpt: string;
  bodyMd: string;
  seoTitle: string;
  seoDescription: string;
};

export type GeneratedDraft = {
  categorySlug: string;
  blog: Record<SocialLang, GeneratedPost>;
  captions: Record<Platform, Record<SocialLang, string>>;
  imagePrompt: string;
};

const TOKEN_RE = /^[A-Za-z0-9._\-]{8,300}$/;

export function llmConfigured(env: NodeJS.ProcessEnv): boolean {
  return TOKEN_RE.test((env.DEEPSEEK_API_KEY ?? "").trim());
}

export function imagesConfigured(env: NodeJS.ProcessEnv): boolean {
  const account = (env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();
  const token = (env.CLOUDFLARE_API_TOKEN ?? "").trim();
  return /^[a-f0-9]{32}$/i.test(account) && TOKEN_RE.test(token);
}

export function parseModelJson(text: string): unknown | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function str(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

export function draftFromModel(value: unknown, cfg: SocialConfig): GeneratedDraft | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const categorySlug = str(raw.categorySlug, 40);
  if (!categorySlug || !cfg.categories.some((category) => category.slug === categorySlug)) return null;
  const blogRaw = raw.blog;
  const captionsRaw = raw.captions;
  if (!blogRaw || typeof blogRaw !== "object" || !captionsRaw || typeof captionsRaw !== "object") return null;
  const blog = {} as GeneratedDraft["blog"];
  for (const lang of cfg.languages) {
    const row = (blogRaw as Record<string, unknown>)[lang];
    if (!row || typeof row !== "object") return null;
    const item = row as Record<string, unknown>;
    const title = str(item.title, 180);
    const excerpt = str(item.excerpt, 400);
    const bodyMd = str(item.bodyMd, 12000);
    const seoTitle = str(item.seoTitle, 70);
    const seoDescription = str(item.seoDescription, 160);
    if (!title || !excerpt || !bodyMd || bodyMd.length < 80 || !seoTitle || !seoDescription) return null;
    blog[lang] = { title, excerpt, bodyMd, seoTitle, seoDescription };
  }
  const captions = {} as GeneratedDraft["captions"];
  for (const platform of PLATFORMS) {
    const row = (captionsRaw as Record<string, unknown>)[platform];
    if (!row || typeof row !== "object") return null;
    const item = row as Record<string, unknown>;
    const en = str(item.en, 6000);
    const fr = str(item.fr, 6000);
    if (!en || !fr) return null;
    captions[platform] = { en, fr };
  }
  const imagePrompt = str(raw.imagePrompt, 400) ?? "Realistic photo of a house under construction in daylight, no text, no logos, no people";
  return { categorySlug, blog, captions, imagePrompt };
}

export function generationPrompt(topic: string, brief: string, cfg: SocialConfig, siteUrl: string): string {
  const categories = cfg.categories.map((category) => category.slug).join(", ");
  const limits = PLATFORMS.map((platform) => platform === "pinterest"
    ? "pinterest first line is the title (max 100), the rest is the description (max 500, including the AI notice), 20 hashtags"
    : `${platform} ${LIMITS[platform].maxChars}/${LIMITS[platform].maxHashtags} hashtags`).join(", ");
  const shape = JSON.stringify({
    categorySlug: "",
    imagePrompt: "",
    blog: {
      en: { title: "", excerpt: "", bodyMd: "", seoTitle: "", seoDescription: "" },
      fr: { title: "", excerpt: "", bodyMd: "", seoTitle: "", seoDescription: "" },
    },
    captions: Object.fromEntries(PLATFORMS.map((platform) => [platform, { en: "", fr: "" }])),
  });
  return [
    "Return one JSON object and nothing else.",
    `Topic: ${topic}`,
    brief ? `Brief: ${brief}` : "",
    `Tone: ${cfg.tone}`,
    `Languages: en and fr.`,
    `Category slug, one of: ${categories}.`,
    `Hashtags to choose from, do not invent others: ${cfg.hashtags.join(" ")}`,
    `Link policy: ${cfg.linkPolicy}. Own site origin: ${siteUrl}. If the policy is none, include no URL. If own-site, at most one https URL on that origin. If allow, at most one https URL.`,
    "No prices, currencies, discounts, or costs. No medical, healing, or cure claims.",
    cfg.bannedWords.length ? `Banned words: ${cfg.bannedWords.join(", ")}` : "",
    "Do not write an attribution line and never write the token {author}. The portal appends the notice after generation and fills {author} with the author assigned to that post.",
    `English notice template, appended later: ${cfg.aiNotice.en}`,
    `French notice template, appended later: ${cfg.aiNotice.fr}`,
    `Caption limits: ${limits}. Each platform caption must be worded differently.`,
    `For pinterest, put the pin title on the first line and the description below it.`,
    `Shape: ${shape}`,
    "Blog body is markdown, at least two short paragraphs, practical, no invented laws.",
  ].filter(Boolean).join("\n");
}

export async function completeJson(prompt: string, env: NodeJS.ProcessEnv, fetchImpl: FetchLike = fetch): Promise<unknown | null> {
  if (!llmConfigured(env)) return null;
  try {
    const response = await fetchImpl("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "deepseek-chat",
        temperature: 0.4,
        messages: [
          { role: "system", content: "You write factual building articles and social captions. Return only JSON." },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (!response.ok) return null;
    const data = JSON.parse(await response.text()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string") return null;
    return parseModelJson(content);
  } catch {
    return null;
  }
}

function sniff(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return "image/webp";
  return null;
}

export async function generateImage(
  prompt: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: FetchLike = fetch,
): Promise<{ bytes: Uint8Array; contentType: "image/jpeg" | "image/png" | "image/webp" } | null> {
  if (!imagesConfigured(env)) return null;
  try {
    const account = env.CLOUDFLARE_ACCOUNT_ID!.trim();
    const response = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt: prompt.slice(0, 400) }),
      },
    );
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (type.startsWith("image/")) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      const contentType = sniff(bytes);
      if (!contentType || bytes.length > 4_000_000) return null;
      return { bytes, contentType };
    }
    const data = JSON.parse(await response.text()) as { result?: { image?: string } };
    const encoded = data.result?.image;
    if (!encoded || encoded.length > 6_000_000) return null;
    const bytes = Uint8Array.from(Buffer.from(encoded, "base64"));
    const contentType = sniff(bytes);
    if (!contentType || bytes.length < 32 || bytes.length > 4_000_000) return null;
    return { bytes, contentType };
  } catch {
    return null;
  }
}
