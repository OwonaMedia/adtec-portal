export const REEL_LEASE_MS = 30 * 60 * 1000;
export const REEL_COOLDOWN_MS = 11 * 60 * 60 * 1000;

export type ClaimRow = {
  id: string;
  status: string;
  scheduledAt: number | null;
  leaseUntil: number | null;
  claimedAt: number | null;
  publishedAt: number | null;
  hasVideo?: boolean;
};

export type ClaimPick = {
  id: string;
  publishOnly: boolean;
};

function byTime(left: number | null, right: number | null): number {
  return (left ?? 0) - (right ?? 0);
}

// Aktive Ausleihe gewinnt, danach eine abgelaufene, danach der nächste fällige Plan.
// Ein zweiter Aufruf in der Laufzeit liefert dieselbe Zeile. Der Abstand sperrt nur einen neuen Plan.
// Steht kein Plan an, darf eine schon gerenderte Zeile mit Datei für einen reinen
// Veröffentlichungs-Durchlauf beansprucht werden (publishOnly): zuletzt gerendert
// zuerst, damit das frischeste fertige Video nicht hinter altem Rückstau wartet.
// Der Abstand gilt auch für diesen Durchlauf – er startet nie in einer Sperrzeit.
export function selectClaimPick(rows: readonly ClaimRow[], now: number, cooldownMs: number): ClaimPick | null {
  const active = rows
    .filter((row) => row.status === "claimed" && row.leaseUntil != null && row.leaseUntil > now)
    .sort((a, b) => byTime(a.leaseUntil, b.leaseUntil) || a.id.localeCompare(b.id));
  if (active.length) return { id: active[0].id, publishOnly: false };

  const expired = rows
    .filter((row) => row.status === "claimed" && (row.leaseUntil == null || row.leaseUntil <= now))
    .sort((a, b) => byTime(a.scheduledAt, b.scheduledAt) || a.id.localeCompare(b.id));
  if (expired.length) return { id: expired[0].id, publishOnly: false };

  let latest = 0;
  for (const row of rows) {
    if (row.status === "rendered" || row.status === "gated" || row.status === "published") {
      latest = Math.max(latest, row.publishedAt ?? 0, row.claimedAt ?? 0);
    }
  }
  if (latest && now - latest < cooldownMs) return null;

  const planned = rows
    .filter((row) => row.status === "planned" && row.scheduledAt != null && row.scheduledAt <= now)
    .sort((a, b) => byTime(a.scheduledAt, b.scheduledAt) || a.id.localeCompare(b.id));
  if (planned.length) return { id: planned[0].id, publishOnly: false };

  const rendered = rows
    .filter((row) => row.status === "rendered" && row.hasVideo)
    .sort((a, b) => byTime(b.claimedAt, a.claimedAt) || byTime(b.scheduledAt, a.scheduledAt) || a.id.localeCompare(b.id));
  if (rendered.length) return { id: rendered[0].id, publishOnly: true };

  return null;
}

export function selectClaim(rows: readonly ClaimRow[], now: number, cooldownMs: number): string | null {
  return selectClaimPick(rows, now, cooldownMs)?.id ?? null;
}
