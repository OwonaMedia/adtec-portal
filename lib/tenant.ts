import { readTenantFile } from "./bundled-tenant";
import { frenchElisionBugs } from "./french";
import { TEXT_KEYS, type LangCode, type TenantConfig, type TenantTexts } from "./tenant-types";

const ID_RE = /^[a-z][a-z0-9-]{0,40}$/;
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{2,60}$/;
const MODULES = ["overview", "tasks", "permits", "budget", "risks", "diary", "documents", "team", "codes", "my"];

const cache = new Map<string, TenantConfig>();

export function tenantIdFrom(env: NodeJS.ProcessEnv = process.env): string {
  const id = (env.TENANT_ID ?? "").trim();
  if (!ID_RE.test(id)) {
    throw new Error(
      `TENANT_ID fehlt oder ist ungueltig (${JSON.stringify(env.TENANT_ID ?? "")}). Setzen Sie TENANT_ID auf den Ordnernamen unter tenants/.`,
    );
  }
  return id;
}

function str(obj: Record<string, unknown>, key: string, where: string): string {
  const v = obj[key];
  if (typeof v !== "string" || !v.trim()) throw new Error(`Mandantenkonfiguration ${where}: Feld ${key} fehlt`);
  return v;
}

function readPrefixes(raw: unknown, where: string): string[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error(`Mandantenkonfiguration ${where}: legacyCustomerNoPrefixes`);
  return raw.map((item) => {
    if (typeof item !== "string" || !/^[A-Z0-9]{2,8}$/.test(item)) {
      throw new Error(`Mandantenkonfiguration ${where}: legacyCustomerNoPrefixes`);
    }
    return item;
  });
}

function hex(obj: Record<string, unknown>, key: string, where: string): string {
  const v = str(obj, key, where);
  if (!HEX.test(v)) throw new Error(`Mandantenkonfiguration ${where}: ${key} ist keine Farbe`);
  return v;
}

function readTexts(raw: unknown, where: string, name: string): TenantTexts {
  if (!raw || typeof raw !== "object") throw new Error(`Mandantenkonfiguration ${where}: Texte fehlen`);
  const o = raw as Record<string, unknown>;
  const out = {} as TenantTexts;
  for (const k of TEXT_KEYS) out[k] = str(o, k, where);
  const bugs = frenchElisionBugs(name, Object.values(out).join("\n"));
  if (bugs.length) throw new Error(`Mandantenkonfiguration ${where}: franzoesische Elision korrigieren (${bugs.join(", ")})`);
  return out;
}

function rejectPersonal(value: string, where: string) {
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value)) {
    throw new Error(`Mandantenkonfiguration ${where}: keine E-Mail-Adressen in der Konfiguration`);
  }
  if (/\+\d{7,}/.test(value)) throw new Error(`Mandantenkonfiguration ${where}: keine Telefonnummern in der Konfiguration`);
}

export function loadTenant(id: string): TenantConfig {
  const known = cache.get(id);
  if (known) return known;
  if (!ID_RE.test(id)) throw new Error(`Unbekannte TENANT_ID "${id}"`);
  const path = `tenants/${id}/config.json`;
  let raw: Record<string, unknown>;
  try {
    raw = readTenantFile(id, "config.json") as Record<string, unknown>;
  } catch {
    throw new Error(`Unbekannte TENANT_ID "${id}": ${path} fehlt`);
  }
  if (raw.id !== id) throw new Error(`Mandantenkonfiguration ${path}: id muss ${id} sein`);
  const name = str(raw, "name", path);
  const colors = raw.colors as Record<string, unknown>;
  const landing = raw.landing as Record<string, unknown>;
  const bot = raw.bot as Record<string, unknown>;
  const textsRaw = raw.texts as Record<string, unknown>;
  if (!colors || !landing || !bot || !textsRaw) throw new Error(`Mandantenkonfiguration ${path}: unvollstaendig`);
  const modules = raw.modules;
  if (!Array.isArray(modules) || modules.some((m) => typeof m !== "string" || !MODULES.includes(m))) {
    throw new Error(`Mandantenkonfiguration ${path}: modules ungueltig`);
  }
  const roleOverrides = raw.roleOverrides;
  if (!roleOverrides || typeof roleOverrides !== "object" || Array.isArray(roleOverrides)) {
    throw new Error(`Mandantenkonfiguration ${path}: roleOverrides fehlt`);
  }
  for (const [role, levels] of Object.entries(roleOverrides as Record<string, unknown>)) {
    if (!levels || typeof levels !== "object") throw new Error(`Mandantenkonfiguration ${path}: Rolle ${role}`);
    for (const [mod, level] of Object.entries(levels as Record<string, unknown>)) {
      if (!MODULES.includes(mod) || (level !== 0 && level !== 1 && level !== 2)) {
        throw new Error(`Mandantenkonfiguration ${path}: Override ${role}.${mod}`);
      }
    }
  }
  const cfg: TenantConfig = {
    id,
    name,
    legalName: str(raw, "legalName", path),
    legalEntity: str(raw, "legalEntity", path),
    domain: str(raw, "domain", path),
    siteUrl: str(raw, "siteUrl", path),
    customerNoPrefix: str(raw, "customerNoPrefix", path),
    legacyCustomerNoPrefixes: readPrefixes(raw.legacyCustomerNoPrefixes, path),
    landing: { themeColor: hex(landing, "themeColor", path), iconHref: str(landing, "iconHref", path) },
    colors: {
      themeLight: hex(colors, "themeLight", path),
      themeDark: hex(colors, "themeDark", path),
      manifestBackground: hex(colors, "manifestBackground", path),
      manifestTheme: hex(colors, "manifestTheme", path),
      accent: hex(colors, "accent", path),
      accentInk: hex(colors, "accentInk", path),
      accentDark: hex(colors, "accentDark", path),
      accentInkDark: hex(colors, "accentInkDark", path),
    },
    manifestSvgIcon: raw.manifestSvgIcon === true,
    modules: modules as string[],
    roleOverrides: roleOverrides as TenantConfig["roleOverrides"],
    bot: {
      telegramUsername: str(bot, "telegramUsername", path),
      messengerUsernameEnv: str(bot, "messengerUsernameEnv", path),
    },
    texts: {
      en: readTexts(textsRaw.en, path + " en", name),
      fr: readTexts(textsRaw.fr, path + " fr", name),
    },
  };
  if (!/^[A-Z0-9]{2,8}$/.test(cfg.customerNoPrefix)) throw new Error(`Mandantenkonfiguration ${path}: customerNoPrefix`);
  if (cfg.legacyCustomerNoPrefixes.includes(cfg.customerNoPrefix)) {
    throw new Error(`Mandantenkonfiguration ${path}: legacyCustomerNoPrefixes`);
  }
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(cfg.bot.telegramUsername)) {
    throw new Error(`Mandantenkonfiguration ${path}: telegramUsername`);
  }
  if (/TOKEN|SECRET|KEY|PASSWORD|[:\s]/.test(cfg.bot.telegramUsername)) {
    throw new Error(`Mandantenkonfiguration ${path}: telegramUsername ist kein Geheimnis`);
  }
  if (!ENV_NAME.test(cfg.bot.messengerUsernameEnv) || /TOKEN|SECRET|KEY|PASSWORD/i.test(cfg.bot.messengerUsernameEnv)) {
    throw new Error(`Mandantenkonfiguration ${path}: Messenger-Variablenname`);
  }
  const langs: LangCode[] = ["en", "fr"];
  for (const lang of langs) for (const value of Object.values(cfg.texts[lang])) rejectPersonal(value, path);
  for (const value of [cfg.name, cfg.legalName, cfg.legalEntity, cfg.domain, cfg.siteUrl]) rejectPersonal(value, path);
  cache.set(id, cfg);
  return cfg;
}

export function tenant(): TenantConfig {
  return loadTenant(tenantIdFrom());
}
