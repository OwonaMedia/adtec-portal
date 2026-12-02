import { randomInt } from "node:crypto";

export type StopScope = "promo" | "all";

// "STOP" beendet Werbung; "STOP ALLE" / "STOP ALL" / "STOP TOUT" beenden alle WhatsApp-Nachrichten.
// Gross-/Kleinschreibung und ueberzaehlige Leerzeichen werden toleriert.
export function parseStop(text: string | null | undefined): StopScope | null {
  const s = (text ?? "").replace(/\s+/g, " ").trim().toUpperCase();
  if (s === "STOP") return "promo";
  if (s === "STOP ALLE" || s === "STOP ALL" || s === "STOP TOUT") return "all";
  return null;
}

// Nur internationales Format; keine Annahmen ueber Laendervorwahlen.
export function normalizePhone(input: string): string | null {
  let s = input.replace(/[\s().-]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  return /^\+[1-9][0-9]{7,14}$/.test(s) ? s : null;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // ohne I, O, 0, 1

export function generateTrackingCode(prefix: string): string {
  let body = "";
  for (let i = 0; i < 8; i++) body += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${body}`;
}

export function normalizeCode(input: string): string {
  return input.replace(/\s+/g, "").toUpperCase();
}

export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export const OTP_TTL_MIN = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_SENDS_PER_HOUR = 3;

// null = Satz nicht festgelegt, dann gibt es keinen Betrag (sichtbarer Platzhalter statt Raten).
export function commissionXaf(value: number, percent: number | null): number | null {
  if (percent === null || Number.isNaN(percent)) return null;
  return Math.round((value * percent) / 100);
}

// Schutz vor Formel-Injektion in Excel/CSV.
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function maskPhone(phone: string): string {
  return phone.length <= 4 ? "****" : `${"*".repeat(phone.length - 4)}${phone.slice(-4)}`;
}

export function isMonth(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}
