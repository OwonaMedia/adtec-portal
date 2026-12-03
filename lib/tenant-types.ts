// Form der Mandantenkonfiguration. Keine Markennamen, keine Geheimnisse.
export const TEXT_KEYS = [
  "roleStaff",
  "acceptIntro",
  "consentChat",
  "consentPromo",
  "consentWa",
  "assistantNoMatch",
  "assistantForwarded",
  "assistantNoPhone",
  "permitResponsible",
] as const;

export type TextKey = (typeof TEXT_KEYS)[number];
export type LangCode = "en" | "fr";

export type TenantTexts = Record<TextKey, string>;

export type TenantConfig = {
  id: string;
  name: string;
  legalName: string;
  legalEntity: string;
  domain: string;
  siteUrl: string;
  customerNoPrefix: string;
  legacyCustomerNoPrefixes: string[];
  landing: { themeColor: string; iconHref: string };
  colors: {
    themeLight: string;
    themeDark: string;
    manifestBackground: string;
    manifestTheme: string;
    accent: string;
    accentInk: string;
    accentDark: string;
    accentInkDark: string;
  };
  manifestSvgIcon: boolean;
  modules: string[];
  roleOverrides: Record<string, Record<string, number>>;
  bot: { telegramUsername: string; messengerUsernameEnv: string };
  texts: Record<LangCode, TenantTexts>;
};
