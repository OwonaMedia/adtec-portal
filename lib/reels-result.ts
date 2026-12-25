import { scrubPublic } from "./social-adapters";
import { isReelPlatform } from "./reels-gate";

export type ReelResultInput = {
  videoUrl: string | null;
  coverUrl: string | null;
  durationSeconds: number | null;
  status: string;
  externalIds: Record<string, string>;
  error: string;
  claimedAt: string | null;
};

export type ReelResultApplied = {
  ok: true;
  status: "rendered" | "published" | "failed" | "gated";
  videoUrl: string | null;
  coverUrl: string | null;
  durationSeconds: number | null;
  externalIds: Record<string, string>;
  error: string | null;
};

const OPEN = new Set(["claimed", "rendered", "gated", "failed", "published"]);

function httpsUrl(value: string | null): string | null | false {
  if (value == null || value.trim() === "") return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return false;
    return url.toString();
  } catch {
    return false;
  }
}

function cleanIds(raw: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!isReelPlatform(key)) continue;
    if (!/^[A-Za-z0-9._:-]{1,120}$/.test(value)) continue;
    out[key] = value;
  }
  return out;
}

export function readReelResult(body: unknown): ReelResultInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const row = body as Record<string, unknown>;
  if (row.status !== "rendered" && row.status !== "published" && row.status !== "failed") return null;
  if (row.videoUrl != null && typeof row.videoUrl !== "string") return null;
  if (row.coverUrl != null && typeof row.coverUrl !== "string") return null;
  if (row.durationSeconds != null && typeof row.durationSeconds !== "number") return null;
  if (row.externalIds != null && (typeof row.externalIds !== "object" || Array.isArray(row.externalIds))) return null;
  if (row.error != null && typeof row.error !== "string") return null;
  if (row.claimedAt != null && (typeof row.claimedAt !== "string" || Number.isNaN(Date.parse(row.claimedAt)))) return null;
  const externalIds: Record<string, string> = {};
  if (row.externalIds && typeof row.externalIds === "object") {
    for (const [key, value] of Object.entries(row.externalIds as Record<string, unknown>)) {
      if (typeof value === "string") externalIds[key] = value;
    }
  }
  return {
    videoUrl: typeof row.videoUrl === "string" ? row.videoUrl : null,
    coverUrl: typeof row.coverUrl === "string" ? row.coverUrl : null,
    durationSeconds: typeof row.durationSeconds === "number" ? row.durationSeconds : null,
    status: row.status,
    externalIds,
    error: typeof row.error === "string" ? row.error : "",
    claimedAt: typeof row.claimedAt === "string" ? row.claimedAt : null,
  };
}

// Claim-Epoche: claimed_at wechselt nur, wenn ein neuer Claim eine abgelaufene
// Lease uebernimmt. Meldet der Worker die claimed_at seines Claims zurueck und
// sie ist unveraendert, gehoert die Zeile noch zu genau diesem Claim – ein
// blosser Lease-Ablauf (langer Render unter Last) ist dann kein Ablehnungsgrund.
// Weicht sie ab, hat ein echter Re-Claim stattgefunden und die Meldung des alten
// Workers ist veraltet. Ohne mitgeschickte Epoche (alter Worker) gilt das
// bisherige Verhalten: keine Epochen-Pruefung.
export function claimIsStale(currentClaimedAtMs: number | null, reportedClaimedAt: string | null): boolean {
  if (!reportedClaimedAt) return false;
  const reported = Date.parse(reportedClaimedAt);
  if (Number.isNaN(reported)) return true;
  if (currentClaimedAtMs == null) return true;
  return currentClaimedAtMs !== reported;
}

// Testmodus speichert die Datei, aber keine Plattform-IDs und keinen veröffentlichten Stand.
export function applyReelResult(
  current: { status: string },
  body: ReelResultInput,
  mode: "test" | "live" | "disabled",
): ReelResultApplied | { ok: false; code: string } {
  if (mode === "disabled") return { ok: false, code: "disabled" };
  if (current.status === "published") {
    return {
      ok: true, status: "published", videoUrl: null, coverUrl: null, durationSeconds: null, externalIds: {}, error: null,
    };
  }
  if (!OPEN.has(current.status)) return { ok: false, code: "state" };
  if (body.status !== "rendered" && body.status !== "published" && body.status !== "failed") return { ok: false, code: "status" };

  const video = httpsUrl(body.videoUrl);
  if (video === false) return { ok: false, code: "video" };
  const cover = httpsUrl(body.coverUrl);
  if (cover === false) return { ok: false, code: "cover" };
  const needsMedia = body.status === "rendered" || body.status === "published";
  if (needsMedia && !video) return { ok: false, code: "video" };
  const duration = body.durationSeconds;
  if (needsMedia && (duration == null || !Number.isInteger(duration) || duration < 1 || duration > 180)) {
    return { ok: false, code: "duration" };
  }

  if (body.status === "failed") {
    const error = scrubPublic(body.error || "failed").trim() || "failed";
    return { ok: true, status: "failed", videoUrl: video || null, coverUrl: cover || null, durationSeconds: duration, externalIds: {}, error };
  }

  if (mode === "test" || body.status === "rendered") {
    return {
      ok: true,
      status: "rendered",
      videoUrl: video,
      coverUrl: cover || null,
      durationSeconds: duration,
      externalIds: {},
      error: null,
    };
  }

  return {
    ok: true,
    status: "published",
    videoUrl: video,
    coverUrl: cover || null,
    durationSeconds: duration,
    externalIds: cleanIds(body.externalIds),
    error: null,
  };
}
