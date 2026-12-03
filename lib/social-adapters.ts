import { pinterestParts } from "./caption-gate";
import { flagOn, isPlatform, PLATFORM_ENV, socialEnabled, socialTestMode, type Platform } from "./social-env";

export type PublishInput = {
  caption: string;
  mediaUrl?: string | null;
  link?: string | null;
};

export type PublishResult =
  | { status: "not_configured"; platform: string }
  | { status: "disabled"; platform: string }
  | { status: "test_mode"; platform: string }
  | { status: "published"; platform: string; externalId: string }
  | { status: "failed"; platform: string; error: string };

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const ID_RE = /^[0-9]{3,20}$/;
const TOKEN_RE = /^[A-Za-z0-9._\-]{8,300}$/;
const GRAPH_RE = /^v\d{1,3}\.\d{1,3}$/;

function present(env: NodeJS.ProcessEnv, name: string): string {
  return (env[name] ?? "").trim();
}

function usable(platform: Platform, env: NodeJS.ProcessEnv): boolean {
  const spec = PLATFORM_ENV[platform];
  if (!flagOn(env[spec.flag])) return false;
  for (const name of spec.vars) {
    const value = present(env, name);
    if (!value) return false;
    if (name === "META_GRAPH_VERSION" && !GRAPH_RE.test(value)) return false;
    if (name.endsWith("_ID") && name !== "META_APP_ID" && name !== "YT_CLIENT_ID" && !ID_RE.test(value)) return false;
    if (name === "META_APP_ID" && !TOKEN_RE.test(value)) return false;
    if (/TOKEN|SECRET|KEY/.test(name) && !TOKEN_RE.test(value)) return false;
    if ((name === "YT_CLIENT_ID" || name === "YT_CLIENT_SECRET" || name === "YT_REFRESH_TOKEN") && !TOKEN_RE.test(value)) return false;
  }
  const optional = spec.optional.map((name) => present(env, name));
  const filled = optional.filter(Boolean);
  if (filled.length !== 0 && filled.length !== optional.length) return false;
  if (filled.length === optional.length && filled.some((value) => !/^[A-Za-z0-9._\-]{4,300}$/.test(value))) return false;
  return true;
}

export type AdapterMode = "not_configured" | "disabled" | "test_mode" | "live";

// Fehlende Freigabe oder fehlende Variablen: not_configured. Global aus: disabled.
// Testmodus ist der Standard und kommt vor jedem Netzwerkaufruf.
export function adapterMode(platform: string, env: NodeJS.ProcessEnv): AdapterMode {
  if (!isPlatform(platform) || !usable(platform, env)) return "not_configured";
  if (!socialEnabled(env)) return "disabled";
  if (socialTestMode(env)) return "test_mode";
  return "live";
}

export function scrubPublic(text: string, env?: NodeJS.ProcessEnv): string {
  let out = text
    .replace(/bearer\s+\S+/gi, "bearer [redacted]")
    .replace(/(access_token|refresh_token|client_secret|api_key|token)=([^&\s]+)/gi, "$1=[redacted]");
  if (env) {
    for (const value of Object.values(env)) {
      if (typeof value === "string" && value.length >= 8) out = out.split(value).join("[redacted]");
    }
  }
  return out.replace(/[A-Za-z0-9_\-]{40,}/g, "[redacted]").slice(0, 240);
}

function httpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function readError(res: Response, env: NodeJS.ProcessEnv): Promise<string> {
  const text = await res.text();
  return scrubPublic(text || `http ${res.status}`, env);
}

async function graph(env: NodeJS.ProcessEnv, path: string, params: Record<string, string>, fetchImpl: FetchLike, tokenName: string): Promise<string> {
  const version = present(env, "META_GRAPH_VERSION");
  const token = present(env, tokenName);
  const response = await fetchImpl(`https://graph.facebook.com/${version}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params),
  });
  if (!response.ok) throw new Error(await readError(response, env));
  const data = JSON.parse(await response.text()) as { id?: string };
  if (!data.id) throw new Error("graph response missing id");
  return data.id;
}

async function publishFacebook(input: PublishInput, env: NodeJS.ProcessEnv, fetchImpl: FetchLike): Promise<string> {
  const pageId = present(env, "FACEBOOK_PAGE_ID");
  const media = httpsUrl(input.mediaUrl);
  if (media) return graph(env, `${pageId}/photos`, { caption: input.caption, url: media }, fetchImpl, "FACEBOOK_PAGE_ACCESS_TOKEN");
  return graph(env, `${pageId}/feed`, { message: input.caption }, fetchImpl, "FACEBOOK_PAGE_ACCESS_TOKEN");
}

async function publishInstagram(input: PublishInput, env: NodeJS.ProcessEnv, fetchImpl: FetchLike): Promise<string> {
  const media = httpsUrl(input.mediaUrl);
  if (!media) throw new Error("instagram requires an https media url");
  const account = present(env, "INSTAGRAM_BUSINESS_ACCOUNT_ID");
  const creation = await graph(env, `${account}/media`, { image_url: media, caption: input.caption }, fetchImpl, "INSTAGRAM_ACCESS_TOKEN");
  return graph(env, `${account}/media_publish`, { creation_id: creation }, fetchImpl, "INSTAGRAM_ACCESS_TOKEN");
}

async function publishLinkedIn(input: PublishInput, env: NodeJS.ProcessEnv, fetchImpl: FetchLike): Promise<string> {
  const org = present(env, "LINKEDIN_ORGANIZATION_ID");
  const response = await fetchImpl("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${present(env, "LINKEDIN_ACCESS_TOKEN")}`,
      "Content-Type": "application/json",
      "X-Restli-Protocol-Version": "2.0.0",
      "LinkedIn-Version": "202511",
    },
    body: JSON.stringify({
      author: `urn:li:organization:${org}`,
      commentary: input.caption,
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  });
  if (!response.ok) throw new Error(await readError(response, env));
  const id = response.headers.get("x-restli-id");
  if (!id) throw new Error("linkedin response missing id");
  return id;
}

function videoTitle(caption: string): string {
  const line = caption.split("\n").map((item) => item.trim()).find((item) => item && !item.startsWith("#") && !item.startsWith("http"));
  const title = (line ?? "Video").replace(/#[\p{L}\p{N}_]+/gu, "").trim();
  return title.slice(0, 100) || "Video";
}

async function publishYouTube(input: PublishInput, env: NodeJS.ProcessEnv, fetchImpl: FetchLike): Promise<string> {
  const media = httpsUrl(input.mediaUrl);
  if (!media) throw new Error("youtube requires an https media url");
  const tokenResponse = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: present(env, "YT_CLIENT_ID"),
      client_secret: present(env, "YT_CLIENT_SECRET"),
      refresh_token: present(env, "YT_REFRESH_TOKEN"),
      grant_type: "refresh_token",
    }),
  });
  if (!tokenResponse.ok) throw new Error(await readError(tokenResponse, env));
  const tokenJson = JSON.parse(await tokenResponse.text()) as { access_token?: string };
  const access = tokenJson.access_token;
  if (!access) throw new Error("youtube token response missing access token");
  const file = await fetchImpl(media);
  if (!file.ok) throw new Error("youtube media fetch failed");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length < 32 || bytes.length > 40_000_000) throw new Error("youtube media size rejected");
  const start = await fetchImpl("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${access}`,
      "Content-Type": "application/json",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(bytes.length),
    },
    body: JSON.stringify({
      snippet: { title: videoTitle(input.caption), description: input.caption.slice(0, 5000), categoryId: "22" },
      status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
    }),
  });
  if (!start.ok) throw new Error(await readError(start, env));
  const location = start.headers.get("location");
  if (!location || !location.startsWith("https://")) throw new Error("youtube upload location missing");
  const uploaded = await fetchImpl(location, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(bytes.length) },
    body: bytes,
  });
  if (!uploaded.ok) throw new Error(await readError(uploaded, env));
  const data = JSON.parse(await uploaded.text()) as { id?: string };
  if (!data.id) throw new Error("youtube response missing id");
  return data.id;
}

async function publishTikTok(input: PublishInput, env: NodeJS.ProcessEnv, fetchImpl: FetchLike): Promise<string> {
  const media = httpsUrl(input.mediaUrl);
  if (!media) throw new Error("tiktok requires an https media url");
  const response = await fetchImpl("https://open.tiktokapis.com/v2/post/publish/video/init/", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${present(env, "TIKTOK_ACCESS_TOKEN")}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify({
      post_info: {
        title: input.caption.slice(0, 2200),
        privacy_level: "PUBLIC_TO_EVERYONE",
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
      },
      source_info: { source: "PULL_FROM_URL", video_url: media },
    }),
  });
  if (!response.ok) throw new Error(await readError(response, env));
  const data = JSON.parse(await response.text()) as { data?: { publish_id?: string }; error?: { code?: string; message?: string } };
  if (data.error?.code && data.error.code !== "ok") throw new Error(scrubPublic(data.error.message || data.error.code, env));
  if (!data.data?.publish_id) throw new Error("tiktok response missing publish id");
  return data.data.publish_id;
}

async function pinterestBearer(env: NodeJS.ProcessEnv, fetchImpl: FetchLike): Promise<string> {
  const access = present(env, "PINTEREST_ACCESS_TOKEN");
  const appId = present(env, "PINTEREST_APP_ID");
  const appSecret = present(env, "PINTEREST_APP_SECRET");
  if (!appId || !appSecret) return access;
  const basic = Buffer.from(`${appId}:${appSecret}`).toString("base64");
  const response = await fetchImpl("https://api.pinterest.com/v5/oauth/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: access }),
  });
  if (!response.ok) throw new Error(await readError(response, env));
  const data = JSON.parse(await response.text()) as { access_token?: string };
  if (!data.access_token) throw new Error("pinterest token response missing access token");
  return data.access_token;
}

async function publishPinterest(input: PublishInput, env: NodeJS.ProcessEnv, fetchImpl: FetchLike): Promise<string> {
  const parts = pinterestParts(input.caption);
  if (!parts.title || parts.title.length > 100 || parts.description.length > 500) {
    throw new Error("pinterest title or description rejected");
  }
  const media = httpsUrl(input.mediaUrl);
  if (!media) throw new Error("pinterest requires an https media url");
  const link = httpsUrl(input.link);
  const bearer = await pinterestBearer(env, fetchImpl);
  const body: Record<string, unknown> = {
    board_id: present(env, "PINTEREST_BOARD_ID"),
    title: parts.title,
    description: parts.description,
    media_source: { source_type: "image_url", url: media },
  };
  if (link) body.link = link;
  const response = await fetchImpl("https://api.pinterest.com/v5/pins", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${bearer}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await readError(response, env));
  const data = JSON.parse(await response.text()) as { id?: string };
  if (!data.id) throw new Error("pinterest response missing id");
  return data.id;
}

async function livePublish(platform: Platform, input: PublishInput, env: NodeJS.ProcessEnv, fetchImpl: FetchLike): Promise<string> {
  if (platform === "facebook") return publishFacebook(input, env, fetchImpl);
  if (platform === "instagram") return publishInstagram(input, env, fetchImpl);
  if (platform === "linkedin") return publishLinkedIn(input, env, fetchImpl);
  if (platform === "youtube") return publishYouTube(input, env, fetchImpl);
  if (platform === "tiktok") return publishTikTok(input, env, fetchImpl);
  if (platform === "pinterest") return publishPinterest(input, env, fetchImpl);
  throw new Error("platform");
}

export async function publishPost(
  platform: string,
  input: PublishInput,
  env: NodeJS.ProcessEnv,
  fetchImpl: FetchLike = fetch,
): Promise<PublishResult> {
  const mode = adapterMode(platform, env);
  if (mode === "not_configured") return { status: "not_configured", platform };
  if (mode === "disabled") return { status: "disabled", platform };
  if (mode === "test_mode") {
    console.log(`social dry-run platform=${platform}`);
    return { status: "test_mode", platform };
  }
  try {
    const externalId = await livePublish(platform as Platform, input, env, fetchImpl);
    return { status: "published", platform, externalId: externalId.slice(0, 200) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "publish failed";
    return { status: "failed", platform, error: scrubPublic(message, env) };
  }
}
