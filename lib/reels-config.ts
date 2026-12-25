import { readTenantFile } from "./bundled-tenant";
import { REEL_PLATFORMS, type ReelPlatform } from "./reels-gate";
import { minSlotGapMinutes } from "./slots";

export type ReelsConfig = {
  enabled: boolean;
  enabledPlatforms: ReelPlatform[];
  timezone: "Europe/Berlin";
  postingSlots: string[];
  durationMin: number;
  durationMax: number;
  sceneCount: number;
  maxAiStills: number;
  cooldownHours: number;
  wordmark: string;
  brandClose: { en: string; fr: string };
  cta: { en: string; fr: string };
  linkPhrase: { en: string; fr: string };
  shortsTag: "#shorts";
  hashtags: string[];
  stockQueries: string[];
  overlays: { en: string[]; fr: string[] };
  notices: { en: { generic: string }; fr: { generic: string } };
  aiNoticeReview: string;
};

const cache = new Map<string, ReelsConfig>();
const MAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE = /\+\d{7,}/;
const OFF_PLATFORMS = ["linkedin", "pinterest"] as const;

function fail(path: string, message: string): never {
  throw new Error(`Reels-Konfiguration ${path}: ${message}`);
}

function text(value: unknown, path: string, field: string, min: number, max: number): string {
  if (typeof value !== "string") fail(path, `${field} fehlt`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) fail(path, `${field} hat die falsche Länge`);
  if (MAIL.test(trimmed) || PHONE.test(trimmed)) fail(path, `${field} enthält Kontaktdaten`);
  return trimmed;
}

function pair(raw: unknown, path: string, field: string, min: number, max: number): { en: string; fr: string } {
  if (!raw || typeof raw !== "object") fail(path, field);
  const row = raw as Record<string, unknown>;
  return { en: text(row.en, path, `${field}.en`, min, max), fr: text(row.fr, path, `${field}.fr`, min, max) };
}

export function loadReelsConfig(id: string, cwd = process.cwd()): ReelsConfig {
  const known = cache.get(id);
  if (known) return known;
  const path = `tenants/${id}/reels.json`;
  let raw: Record<string, unknown>;
  try {
    raw = readTenantFile(id, "reels.json", cwd) as Record<string, unknown>;
  } catch {
    fail(path, "Datei fehlt");
  }
  if (typeof raw.enabled !== "boolean") fail(path, "enabled");

  const platformsRaw = raw.platforms;
  if (!platformsRaw || typeof platformsRaw !== "object") fail(path, "platforms");
  const flags = platformsRaw as Record<string, unknown>;
  for (const name of OFF_PLATFORMS) if (flags[name] !== false) fail(path, `${name} bleibt aus`);
  const enabledPlatforms: ReelPlatform[] = [];
  for (const name of REEL_PLATFORMS) {
    if (typeof flags[name] !== "boolean") fail(path, name);
    if (flags[name] === true) enabledPlatforms.push(name);
  }
  if (!enabledPlatforms.length) fail(path, "platforms");

  if (raw.timezone !== "Europe/Berlin") fail(path, "timezone muss Europe/Berlin sein");
  const slotsRaw = raw.postingSlots;
  if (!Array.isArray(slotsRaw)) fail(path, "postingSlots");
  const postingSlots = slotsRaw.map((slot, index) => text(slot, path, `slot ${index}`, 5, 5));
  if (postingSlots.length !== 2 || postingSlots.some((slot) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot))) fail(path, "postingSlots");
  if (new Set(postingSlots).size !== postingSlots.length) fail(path, "postingSlots doppelt");

  const length = raw.length;
  if (!length || typeof length !== "object") fail(path, "length");
  const span = length as Record<string, unknown>;
  if (span.minSeconds !== 30 || span.maxSeconds !== 45) fail(path, "length");
  if (raw.sceneCount !== 5) fail(path, "sceneCount");
  if (raw.maxAiStills !== 1) fail(path, "maxAiStills");
  // Der gespeicherte cooldownHours-Wert ist eine Obergrenze. Wirksam wird
  // der kleinere Wert aus Obergrenze und kleinstem Slot-Abstand minus
  // 30 Minuten: Mit 11 Stunden gegen 9,5 beziehungsweise 7,5 Stunden
  // Slot-Abstand hat die Planung sonst systematisch den zweiten Tages-Slot
  // übersprungen (Befund 23./24.12.2026: zwei Reels pro Tag erzeugt, nur
  // eines fällig). So bleibt jeder konfigurierte Slot erreichbar, egal wie
  // die Obergrenze steht. Lassen die Slots gar keinen positiven Abstand zu,
  // wird die Konfiguration laut abgelehnt statt still falsch zu planen.
  const cooldownCap = raw.cooldownHours;
  if (typeof cooldownCap !== "number" || !Number.isFinite(cooldownCap) || cooldownCap <= 0) fail(path, "cooldownHours");
  const slotCapHours = minSlotGapMinutes(postingSlots) / 60 - 0.5;
  if (slotCapHours <= 0) fail(path, "postingSlots lassen keinen Abstand unter dem Slot-Abstand zu");
  const cooldownHours = Math.min(cooldownCap, slotCapHours);

  const hashtagsRaw = raw.hashtags;
  if (!Array.isArray(hashtagsRaw) || !hashtagsRaw.length || hashtagsRaw.length > 4) fail(path, "hashtags");
  const hashtags = hashtagsRaw.map((item, index) => {
    const tag = text(item, path, `hashtag ${index}`, 2, 40);
    if (!/^#[\p{L}\p{N}_]+$/u.test(tag) || tag.toLowerCase() === "#shorts") fail(path, "hashtag");
    return tag;
  });
  if (raw.shortsTag !== "#shorts") fail(path, "shortsTag");

  const queriesRaw = raw.stockQueries;
  if (!Array.isArray(queriesRaw) || queriesRaw.length < 3) fail(path, "stockQueries");
  const stockQueries = queriesRaw.map((item, index) => text(item, path, `query ${index}`, 3, 80));

  const overlaysRaw = raw.overlays;
  if (!overlaysRaw || typeof overlaysRaw !== "object") fail(path, "overlays");
  const overlayRow = overlaysRaw as Record<string, unknown>;
  const overlays = {
    en: readLines(overlayRow.en, path, "overlays.en"),
    fr: readLines(overlayRow.fr, path, "overlays.fr"),
  };

  const noticeRaw = raw.aiNotice;
  if (!noticeRaw || typeof noticeRaw !== "object") fail(path, "aiNotice");
  const notice = noticeRaw as Record<string, unknown>;
  const en = notice.en;
  const fr = notice.fr;
  if (!en || typeof en !== "object" || !fr || typeof fr !== "object") fail(path, "aiNotice");
  const notices = {
    en: {
      generic: text((en as Record<string, unknown>).generic, path, "aiNotice.en.generic", 8, 160),
    },
    fr: { generic: text((fr as Record<string, unknown>).generic, path, "aiNotice.fr.generic", 8, 160) },
  };
  const aiNoticeReview = text(raw.aiNoticeReview, path, "aiNoticeReview", 8, 80);
  const approved = /^approved \d{4}-\d{2}-\d{2}$/.test(aiNoticeReview);
  if (!approved && !aiNoticeReview.includes("TODO_OWNER_REVIEW")) {
    fail(path, "aiNoticeReview muss TODO_OWNER_REVIEW oder approved JJJJ-MM-TT tragen");
  }

  const cfg: ReelsConfig = {
    enabled: raw.enabled,
    enabledPlatforms,
    timezone: "Europe/Berlin",
    postingSlots,
    durationMin: 30,
    durationMax: 45,
    sceneCount: 5,
    maxAiStills: 1,
    cooldownHours,
    wordmark: text(raw.wordmark, path, "wordmark", 2, 40),
    brandClose: pair(raw.brandClose, path, "brandClose", 8, 80),
    cta: pair(raw.cta, path, "cta", 2, 40),
    linkPhrase: pair(raw.linkPhrase, path, "linkPhrase", 4, 40),
    shortsTag: "#shorts",
    hashtags,
    stockQueries,
    overlays,
    notices,
    aiNoticeReview,
  };
  cache.set(id, cfg);
  return cfg;
}

function readLines(value: unknown, path: string, field: string): string[] {
  if (!Array.isArray(value) || value.length !== 5) fail(path, field);
  return value.map((item, index) => text(item, path, `${field}.${index}`, 2, 80));
}
