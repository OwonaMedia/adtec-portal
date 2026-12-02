import type { Lang } from "./i18n";

export function ymd(v: unknown): string {
  if (!v) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

export function dateTime(v: unknown, lang: Lang): string {
  if (!v) return "";
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(lang === "fr" ? "fr-FR" : "en-GB", { timeZone: "Africa/Douala" });
}

export function xaf(v: unknown, lang: Lang): string {
  const n = Number(v ?? 0);
  return `${new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 0 }).format(n)} XAF`;
}
