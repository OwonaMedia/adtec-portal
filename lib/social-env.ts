// Namen der Umgebungsvariablen. Werte stehen nie im Repo.
export const PLATFORMS = ["facebook", "instagram", "youtube", "linkedin", "tiktok", "pinterest"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const SOCIAL_LANGS = ["en", "fr"] as const;
export type SocialLang = (typeof SOCIAL_LANGS)[number];

export function isPlatform(value: string): value is Platform {
  return (PLATFORMS as readonly string[]).includes(value);
}

export function isSocialLang(value: string): value is SocialLang {
  return value === "en" || value === "fr";
}

export const PLATFORM_ENV: Record<Platform, { flag: string; vars: readonly string[]; optional: readonly string[] }> = {
  facebook: {
    flag: "SOCIAL_FACEBOOK_ENABLED",
    vars: ["FACEBOOK_PAGE_ID", "FACEBOOK_PAGE_ACCESS_TOKEN", "META_GRAPH_VERSION", "META_APP_ID", "META_APP_SECRET"],
    optional: [],
  },
  instagram: {
    flag: "SOCIAL_INSTAGRAM_ENABLED",
    vars: ["INSTAGRAM_BUSINESS_ACCOUNT_ID", "INSTAGRAM_ACCESS_TOKEN", "META_GRAPH_VERSION", "META_APP_ID", "META_APP_SECRET"],
    optional: [],
  },
  youtube: {
    flag: "SOCIAL_YOUTUBE_ENABLED",
    vars: ["YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_REFRESH_TOKEN"],
    optional: [],
  },
  linkedin: {
    flag: "SOCIAL_LINKEDIN_ENABLED",
    vars: ["LINKEDIN_ORGANIZATION_ID", "LINKEDIN_ACCESS_TOKEN"],
    optional: [],
  },
  tiktok: {
    flag: "SOCIAL_TIKTOK_ENABLED",
    vars: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "TIKTOK_ACCESS_TOKEN"],
    optional: [],
  },
  pinterest: {
    flag: "SOCIAL_PINTEREST_ENABLED",
    vars: ["PINTEREST_ACCESS_TOKEN", "PINTEREST_BOARD_ID"],
    optional: ["PINTEREST_APP_ID", "PINTEREST_APP_SECRET"],
  },
};

export const SOCIAL_ENV_NAMES = [
  "FACEBOOK_PAGE_ID",
  "FACEBOOK_PAGE_ACCESS_TOKEN",
  "INSTAGRAM_BUSINESS_ACCOUNT_ID",
  "INSTAGRAM_ACCESS_TOKEN",
  "META_APP_ID",
  "META_APP_SECRET",
  "META_GRAPH_VERSION",
  "LINKEDIN_ORGANIZATION_ID",
  "LINKEDIN_ACCESS_TOKEN",
  "YT_CLIENT_ID",
  "YT_CLIENT_SECRET",
  "YT_REFRESH_TOKEN",
  "TIKTOK_CLIENT_KEY",
  "TIKTOK_CLIENT_SECRET",
  "TIKTOK_ACCESS_TOKEN",
  "PINTEREST_ACCESS_TOKEN",
  "PINTEREST_BOARD_ID",
  "PINTEREST_APP_ID",
  "PINTEREST_APP_SECRET",
  "DEEPSEEK_API_KEY",
  "YOUTUBE_API_KEY",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
  "SOCIAL_ENABLED",
  "SOCIAL_TEST_MODE",
  ...PLATFORMS.map((platform) => PLATFORM_ENV[platform].flag),
] as const;

const ON = new Set(["1", "true", "on", "yes"]);
const OFF = new Set(["0", "false", "off", "no"]);

export function flagOn(value: string | undefined): boolean {
  return ON.has((value ?? "").trim().toLowerCase());
}

// Standard aus: nur ein ausdrückliches An schaltet den Versand frei.
export function socialEnabled(env: NodeJS.ProcessEnv): boolean {
  return flagOn(env.SOCIAL_ENABLED);
}

// Standard an: Trockenlauf, kein externer Aufruf. Nur ein ausdrückliches Aus erlaubt Live-Aufrufe.
export function socialTestMode(env: NodeJS.ProcessEnv): boolean {
  const value = (env.SOCIAL_TEST_MODE ?? "").trim().toLowerCase();
  if (OFF.has(value)) return false;
  return true;
}
