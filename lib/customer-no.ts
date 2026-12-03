// Neue Kundennummern nutzen das Präfix aus der Mandantenkonfiguration.
// Eine schon vergebene Nummer bleibt gültig, auch wenn das Präfix später wechselt.

export function customerNoFromSeq(prefix: string, seq: number): string {
  if (!/^[A-Z0-9]{2,8}$/.test(prefix)) throw new Error("customerNoPrefix");
  if (!Number.isInteger(seq) || seq < 0 || seq > 999999) throw new Error("customerNoSeq");
  return `${prefix}-${String(seq).padStart(6, "0")}`;
}

export function acceptedCustomerPrefixes(current: string, legacy: readonly string[]): string[] {
  const all = [current, ...legacy].map((item) => item.trim().toUpperCase()).filter((item) => /^[A-Z0-9]{2,8}$/.test(item));
  return [...new Set(all)];
}

export function customerNoPattern(prefixes: readonly string[]): RegExp {
  const body = prefixes.map((item) => item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return new RegExp(`^(?:${body})-\\d{6}$`);
}

export function isAcceptedCustomerNo(value: string, prefixes: readonly string[]): boolean {
  return prefixes.length > 0 && customerNoPattern(prefixes).test(value.trim().toUpperCase());
}
