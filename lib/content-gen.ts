import { LIMITS } from "./caption-gate";
import { frenchElisionBugs } from "./french";
import type { SocialConfig } from "./social-config";
import { PLATFORMS, type Platform, type SocialLang } from "./social-env";
import type { FetchLike } from "./social-adapters";
import { consultBeforeCoverRepair, markCoverRepairOutcome, type ConsultRunner } from "./repair-consult";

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

export const DRAFT_LIMITS = {
  categorySlug: 40,
  title: 180,
  excerpt: 400,
  bodyMin: 80,
  bodyMd: 12000,
  seoTitle: 70,
  seoDescription: 160,
  caption: 6000,
  imagePrompt: 400,
} as const;

// Schneidet an der letzten Wortgrenze. Kein Auslassungszeichen, damit der Satz nicht abbricht.
export function withImageContext(subject: string, context: string, max = DRAFT_LIMITS.imagePrompt): string {
  const scene = context.trim().replace(/\s+/g, " ");
  const detail = subject.trim().replace(/\s+/g, " ");
  const joined = [scene, detail].filter(Boolean).join(" ");
  return trimAtWord(joined, max);
}

export function trimAtWord(value: string, max: number): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length <= max) return trimmed;
  const head = trimmed.slice(0, max);
  const space = head.lastIndexOf(" ");
  if (space < 1) return "";
  return head.slice(0, space).trimEnd();
}

export function llmConfigured(env: NodeJS.ProcessEnv): boolean {
  return TOKEN_RE.test((env.DEEPSEEK_API_KEY ?? "").trim());
}

const ACCOUNT_RE = /^[a-f0-9]{32}$/i;

// Alle vollstaendigen Cloudflare-Zugangspaare fuer die Bild-Erzeugung:
// Primaerpaar plus nummerierte Paare (_2 bis _6), dieselben Konten, die
// auch die anderen Verbraucher auf dem Server rotieren. Die Reihenfolge
// ist die Versuchreihenfolge; doppelte Konten werden nur einmal versucht.
export function imageCredentialSets(env: NodeJS.ProcessEnv): Array<{ account: string; token: string }> {
  const sets: Array<{ account: string; token: string }> = [];
  const seen = new Set<string>();
  for (const suffix of ["", "_2", "_3", "_4", "_5", "_6"]) {
    const account = (env[`CLOUDFLARE_ACCOUNT_ID${suffix}`] ?? "").trim();
    const token = (env[`CLOUDFLARE_API_TOKEN${suffix}`] ?? "").trim();
    if (!ACCOUNT_RE.test(account) || !TOKEN_RE.test(token)) continue;
    if (seen.has(account)) continue;
    seen.add(account);
    sets.push({ account, token });
  }
  return sets;
}

export function imagesConfigured(env: NodeJS.ProcessEnv): boolean {
  return imageCredentialSets(env).length > 0;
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

function hard(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

function soft(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cut = trimAtWord(value, max);
  return cut || null;
}

type ParsedDraft = { ok: true; draft: GeneratedDraft } | { ok: false; reason: string };

function parseDraft(value: unknown, cfg: SocialConfig): ParsedDraft {
  if (!value || typeof value !== "object") return { ok: false, reason: "empty" };
  const raw = value as Record<string, unknown>;
  const categorySlug = hard(raw.categorySlug, DRAFT_LIMITS.categorySlug);
  if (!categorySlug || !cfg.categories.some((category) => category.slug === categorySlug)) {
    return { ok: false, reason: "category" };
  }
  const blogRaw = raw.blog;
  const captionsRaw = raw.captions;
  if (!blogRaw || typeof blogRaw !== "object" || !captionsRaw || typeof captionsRaw !== "object") {
    return { ok: false, reason: "shape" };
  }
  const blog = {} as GeneratedDraft["blog"];
  for (const lang of cfg.languages) {
    const row = (blogRaw as Record<string, unknown>)[lang];
    if (!row || typeof row !== "object") return { ok: false, reason: `${lang}.blog` };
    const item = row as Record<string, unknown>;
    const title = soft(item.title, DRAFT_LIMITS.title);
    const excerpt = soft(item.excerpt, DRAFT_LIMITS.excerpt);
    const bodyMd = hard(item.bodyMd, DRAFT_LIMITS.bodyMd);
    const seoTitle = soft(item.seoTitle, DRAFT_LIMITS.seoTitle);
    const seoDescription = soft(item.seoDescription, DRAFT_LIMITS.seoDescription);
    if (!title) return { ok: false, reason: `${lang}.title` };
    if (!excerpt) return { ok: false, reason: `${lang}.excerpt` };
    if (!bodyMd || bodyMd.length < DRAFT_LIMITS.bodyMin) return { ok: false, reason: `${lang}.body` };
    if (!seoTitle) return { ok: false, reason: `${lang}.seoTitle` };
    if (!seoDescription) return { ok: false, reason: `${lang}.seoDescription` };
    blog[lang] = { title, excerpt, bodyMd, seoTitle, seoDescription };
  }
  const captions = {} as GeneratedDraft["captions"];
  for (const platform of PLATFORMS) {
    const row = (captionsRaw as Record<string, unknown>)[platform];
    if (!row || typeof row !== "object") return { ok: false, reason: `caption.${platform}` };
    const item = row as Record<string, unknown>;
    const en = soft(item.en, DRAFT_LIMITS.caption);
    const fr = soft(item.fr, DRAFT_LIMITS.caption);
    if (!en) return { ok: false, reason: `caption.${platform}.en` };
    if (!fr) return { ok: false, reason: `caption.${platform}.fr` };
    captions[platform] = { en, fr };
  }
  const imagePrompt = soft(raw.imagePrompt, DRAFT_LIMITS.imagePrompt)
    ?? "Realistic photo of a house under construction in daylight, no text, no logos, no people";
  return { ok: true, draft: { categorySlug, blog, captions, imagePrompt } };
}

export function draftFromModel(value: unknown, cfg: SocialConfig): GeneratedDraft | null {
  const parsed = parseDraft(value, cfg);
  return parsed.ok ? parsed.draft : null;
}

export function draftFailure(value: unknown, cfg: SocialConfig): string | null {
  const parsed = parseDraft(value, cfg);
  return parsed.ok ? null : parsed.reason;
}

function hasCompany(text: string, companyName: string): boolean {
  return text.toLowerCase().includes(companyName.trim().toLowerCase());
}

// Der Firmenname steht als fertiger String im Text. d' oder qu' vor einem Konsonanten bleibt ein Fehler.
export function brandIssue(draft: GeneratedDraft, companyName: string): string | null {
  const name = companyName.trim();
  if (!name) return "brand";
  const head = name.split(/\s+/)[0] ?? name;
  for (const lang of ["en", "fr"] as const) {
    const post = draft.blog[lang];
    if (!post || !hasCompany(post.bodyMd, name)) return `${lang}.body.brand`;
    if (!hasCompany(post.excerpt, name)) return `${lang}.excerpt.brand`;
    if (frenchElisionBugs(head, `${post.bodyMd}\n${post.excerpt}`).length) return `${lang}.elision`;
  }
  for (const platform of PLATFORMS) {
    for (const lang of ["en", "fr"] as const) {
      const caption = draft.captions[platform]?.[lang] ?? "";
      if (!hasCompany(caption, name)) return `caption.${platform}.${lang}.brand`;
      if (frenchElisionBugs(head, caption).length) return `caption.${platform}.${lang}.elision`;
    }
  }
  return null;
}

export function generationPrompt(topic: string, brief: string, cfg: SocialConfig, siteUrl: string, companyName: string): string {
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
    companyName
      ? `Company name, write this exact string naturally in the English and French body, the English and French excerpt, and every caption: ${companyName}. In French use a real sentence. If the name starts with a consonant, write de ${companyName.split(/\s+/)[0]}, never d' or qu' in front of it.`
      : "",
    cfg.imageContext
      ? `imagePrompt must show this setting and nothing that contradicts it: ${cfg.imageContext}`
      : "",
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
    `English blog.en limits: title <= ${DRAFT_LIMITS.title}, excerpt <= ${DRAFT_LIMITS.excerpt}, bodyMd >= ${DRAFT_LIMITS.bodyMin} and <= ${DRAFT_LIMITS.bodyMd}, seoTitle <= ${DRAFT_LIMITS.seoTitle}, seoDescription <= ${DRAFT_LIMITS.seoDescription} characters.`,
    `French blog.fr limits: title <= ${DRAFT_LIMITS.title}, excerpt <= ${DRAFT_LIMITS.excerpt}, bodyMd >= ${DRAFT_LIMITS.bodyMin} and <= ${DRAFT_LIMITS.bodyMd}, seoTitle <= ${DRAFT_LIMITS.seoTitle}, seoDescription <= ${DRAFT_LIMITS.seoDescription} characters.`,
    `Each caption in en and in fr is <= ${DRAFT_LIMITS.caption} characters and within its platform limit. imagePrompt <= ${DRAFT_LIMITS.imagePrompt}. categorySlug <= ${DRAFT_LIMITS.categorySlug}.`,
    `Shape: ${shape}`,
    "Blog body is markdown, at least two short paragraphs, practical, no invented laws.",
  ].filter(Boolean).join("\n");
}

export async function completeDraft(
  prompt: string,
  cfg: SocialConfig,
  env: NodeJS.ProcessEnv,
  fetchImpl: FetchLike = fetch,
  companyName = "",
): Promise<{ draft: GeneratedDraft | null; reason: string | null; calls: number }> {
  let reason: string | null = "empty";
  for (let call = 0; call < 2; call += 1) {
    const asked = call === 0
      ? prompt
      : `${prompt}\nThe previous JSON was invalid (${reason}). Obey the field limits and return one JSON object.`;
    const model = await completeJson(asked, env, fetchImpl);
    const draft = draftFromModel(model, cfg);
    if (draft) {
      const brand = companyName ? brandIssue(draft, companyName) : null;
      if (!brand) return { draft, reason: null, calls: call + 1 };
      reason = brand;
      continue;
    }
    reason = draftFailure(model, cfg) ?? "empty";
  }
  return { draft: null, reason, calls: 2 };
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

// Fehlschlaege der Bild-Erzeugung je Zugangspaar strukturiert protokollieren
// (Paar-Index, HTTP-Status, Cloudflare-Fehlercodes aus dem Antwort-Body,
// Fehlertyp bei Exceptions) – bis 17.12.2026 wurde jeder Fehler stumm
// verschluckt, wodurch ein fehlgeschlagenes Blog-Cover (Tenant-Lauf vom
// 17.12.2026, 22:55) nicht diagnostizierbar war. Keine Zugangsdaten im Log.
// Das Verhalten
// bleibt unveraendert fail-open: null erst, wenn alle Paare fehlschlagen.
function logImageFailure(pairIndex: number, detail: string): void {
  console.error(`generateImage: pair ${pairIndex} failed (${detail})`);
}

async function cloudflareErrorSummary(response: Response): Promise<string> {
  try {
    const data = JSON.parse(await response.text()) as { errors?: Array<{ code?: unknown; message?: unknown }> };
    if (!Array.isArray(data?.errors)) return "";
    return data.errors
      .map((entry) => `code ${String(entry?.code ?? "?")}: ${String(entry?.message ?? "").slice(0, 200)}`)
      .join("; ");
  } catch {
    return "";
  }
}

async function generateImageWithSet(
  prompt: string,
  set: { account: string; token: string },
  fetchImpl: FetchLike,
  pairIndex: number,
): Promise<{ bytes: Uint8Array; contentType: "image/jpeg" | "image/png" | "image/webp" } | null> {
  try {
    const response = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${set.account}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${set.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt: prompt.slice(0, 400) }),
      },
    );
    if (!response.ok) {
      const cfErrors = await cloudflareErrorSummary(response);
      logImageFailure(pairIndex, `HTTP ${response.status}${cfErrors ? `, Cloudflare: ${cfErrors}` : ""}`);
      return null;
    }
    const type = response.headers.get("content-type") ?? "";
    if (type.startsWith("image/")) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      const contentType = sniff(bytes);
      if (!contentType || bytes.length > 4_000_000) {
        logImageFailure(pairIndex, `HTTP ${response.status}, unusable image payload`);
        return null;
      }
      return { bytes, contentType };
    }
    const data = JSON.parse(await response.text()) as { result?: { image?: string } };
    const encoded = data.result?.image;
    if (!encoded || encoded.length > 6_000_000) {
      logImageFailure(pairIndex, `HTTP ${response.status}, no image in response`);
      return null;
    }
    const bytes = Uint8Array.from(Buffer.from(encoded, "base64"));
    const contentType = sniff(bytes);
    if (!contentType || bytes.length < 32 || bytes.length > 4_000_000) {
      logImageFailure(pairIndex, `HTTP ${response.status}, invalid image bytes`);
      return null;
    }
    return { bytes, contentType };
  } catch (error) {
    logImageFailure(pairIndex, `exception ${error instanceof Error ? error.name : "unknown"}`);
    return null;
  }
}

export async function generateImage(
  prompt: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: FetchLike = fetch,
): Promise<{ bytes: Uint8Array; contentType: "image/jpeg" | "image/png" | "image/webp" } | null> {
  // Ist das Tageskontingent eines Kontos erschoepft (HTTP 429) oder ein
  // Konto defekt, wird das naechste Zugangspaar versucht statt aufzugeben.
  // Erst wenn alle Paare fehlschlagen, bleibt das Ergebnis null.
  for (const [pairIndex, set] of imageCredentialSets(env).entries()) {
    const image = await generateImageWithSet(prompt, set, fetchImpl, pairIndex);
    if (image) return image;
  }
  return null;
}

export type CoverResult = {
  image: { bytes: Uint8Array; contentType: "image/jpeg" | "image/png" | "image/webp" } | null;
  repaired: boolean;
  passes: number;
  // C3-Konsultation (nur gesetzt, wenn der Lauf mit Repair-Kontext und
  // Modus shadow/enforce lief): Beleg-Refs des Repair-Gedächtnisses und
  // die Eskalations-Markierung, wenn enforce die Korrektur gestoppt hat.
  consultMode?: string;
  consultationRef?: string;
  memoryRef?: string;
  escalated?: boolean;
};

export type CoverRepairContext = {
  tenantId: string;
  jobId?: string;
  runner?: ConsultRunner;
};

// Cover-Reparatur an der Bild-Station des Blog-Generators (Repair Stufe 1,
// Mandanten, 19.12.2026): Schlaegt die Cover-Erzeugung trotz voller
// Paar-Rotation fehl, genau EIN Zweitdurchlauf mit identischem Prompt –
// noch vor dem Insert, damit kein Beitrag ohne Cover entsteht, wenn ein
// einzelner Durchlauf nur kurz hakt. Der Erfolg wird im Job-Ergebnis als
// images:"repaired" sichtbar statt still als "failed" bei generated:1.
// Strukturierte Protokoll-Zeilen (Station/Signatur/Korrektur/Ergebnis)
// als Datenquelle eines spaeteren Repair-Gedaechtnisses; keine
// Zugangsdaten im Log. Mandanten-Trennung: Der Blog-Lauf laeuft je Mandant
// in eigener Konfiguration/eigenem Log, das Protokoll bleibt dort.
export async function generateCoverWithRepair(
  prompt: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: FetchLike = fetch,
  repair?: CoverRepairContext,
): Promise<CoverResult> {
  if (imageCredentialSets(env).length === 0) return { image: null, repaired: false, passes: 0 };
  const first = await generateImage(prompt, env, fetchImpl);
  if (first) return { image: first, repaired: false, passes: 1 };
  console.error("blog cover repair: station=image signature=cover_generation_failed correction=second_pass result=attempting");
  // C3 (19./20.12.2026): Vor der Korrektur konsultieren + Beleg sichern.
  // Ohne Repair-Kontext oder im off-Modus bleibt der Ablauf exakt Stufe 1.
  // In enforce stoppt ein fehlender Beleg die Korrektur (Eskalation) –
  // der Beitrag erscheint dann ehrlich ohne Cover statt mit einer
  // unbelegten Korrektur; der Ausgang wird trotzdem im Gedächtnis des
  // Mandanten festgehalten.
  const consult = repair
    ? await consultBeforeCoverRepair({ tenantId: repair.tenantId, jobId: repair.jobId, env, runner: repair.runner })
    : null;
  const consultFields = consult
    ? { consultMode: consult.mode, consultationRef: consult.consultationRef, memoryRef: consult.memoryRef }
    : {};
  if (consult && repair) {
    console.error(
      `blog cover repair consult: station=image signature=cover_generation_failed mode=${consult.mode} evidence=${consult.evidenceOk ? "ok" : "missing"} consultation_ref=${consult.consultationRef || "-"} memory_ref=${consult.memoryRef || "-"} result=${consult.blockCorrection ? "escalated" : "proceeding"}`,
    );
    if (consult.blockCorrection) {
      await markCoverRepairOutcome({
        tenantId: repair.tenantId, jobId: repair.jobId, env, runner: repair.runner,
        helped: false, note: "escalated: no consultation evidence (enforce)",
      });
      return { image: null, repaired: false, passes: 1, escalated: true, ...consultFields };
    }
  }
  const second = await generateImage(prompt, env, fetchImpl);
  if (consult && repair) {
    await markCoverRepairOutcome({
      tenantId: repair.tenantId, jobId: repair.jobId, env, runner: repair.runner,
      helped: Boolean(second), note: second ? "second_pass repaired the cover" : "second_pass failed",
    });
  }
  if (second) {
    console.error("blog cover repair: station=image signature=cover_generation_failed correction=second_pass result=repaired");
    return { image: second, repaired: true, passes: 2, ...consultFields };
  }
  console.error("blog cover repair: station=image signature=cover_generation_failed correction=second_pass result=failed");
  return { image: null, repaired: false, passes: 2, ...consultFields };
}
