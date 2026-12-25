import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { voiceMode } from "../lib/reels-voice.ts";
import { selectClaim, selectClaimPick, REEL_LEASE_MS, REEL_COOLDOWN_MS } from "../lib/reels-claim.ts";
import { minSlotGapMinutes, nextSlot } from "../lib/slots.ts";
import { gateReelCaption, buildReelCaptions } from "../lib/reels-gate.ts";
import { composeReel } from "../lib/reels-plan.ts";
import { loadReelsConfig } from "../lib/reels-config.ts";
import { reelsEnabled, reelsMode, reelsTestMode } from "../lib/reels-env.ts";
import { applyReelResult, claimIsStale, readReelResult } from "../lib/reels-result.ts";

const root = new URL("..", import.meta.url).pathname;
const HOUR = 60 * 60 * 1000;

const notice = {
  en: {
    generic: "AI-generated voice. AI images.",
  },
  fr: {
    generic: "Voix générée par une IA. Images générées par une IA.",
  },
};

test("Stimme: kein Klon mehr, immer eine generische KI-Stimme", () => {
  // Der Klon-Modus ist am 11.12.2026 entfernt: Der Worker hat den Klon nie
  // gesprochen (NDASIs synthesize_voice spricht nur generische Stimmen), die
  // alte "clone_salomon"-Zeile hat in Caption und Hinweis falsch gelabelt.
  for (const [name, lang] of [
    ["Salomon Owona", "en"],
    ["  Salomon Owona  ", "en"],
    ["Salomon Owona", "fr"],
    ["Salomon Owona", "EN"],
    ["Salomon Owona Jr", "en"],
    ["Etuge Lovert", "en"],
    ["Ronald Akwo Ghong", "fr"],
    ["Managing director", "en"],
    ["", "en"],
  ]) {
    assert.equal(voiceMode(name, lang), "generic_tts", `${name} ${lang}`);
  }
});

test("Ausleihe ist idempotent und respektiert Lease und Abstand", () => {
  const now = Date.parse("2026-06-15T10:00:00Z");
  const due = now - HOUR;
  const planned = (id, scheduledAt = due) => ({
    id, status: "planned", scheduledAt, leaseUntil: null, claimedAt: null, publishedAt: null,
  });
  assert.equal(selectClaim([planned("a"), planned("b", due + 1000)], now, REEL_COOLDOWN_MS), "a");

  const held = {
    id: "a", status: "claimed", scheduledAt: due, leaseUntil: now + REEL_LEASE_MS, claimedAt: now - 1000, publishedAt: null,
  };
  assert.equal(selectClaim([held, planned("b")], now, REEL_COOLDOWN_MS), "a");

  const expired = { ...held, leaseUntil: now - 1 };
  assert.equal(selectClaim([expired, planned("b")], now, REEL_COOLDOWN_MS), "a");

  const recent = {
    id: "done", status: "published", scheduledAt: due - 2 * HOUR, leaseUntil: null,
    claimedAt: now - 2 * HOUR, publishedAt: now - 2 * HOUR,
  };
  assert.equal(selectClaim([recent, planned("b")], now, REEL_COOLDOWN_MS), null);
  assert.equal(selectClaim([recent, expired], now, REEL_COOLDOWN_MS), "a");

  const later = { ...planned("later"), scheduledAt: now + HOUR };
  assert.equal(selectClaim([later], now, REEL_COOLDOWN_MS), null);
  assert.equal(REEL_COOLDOWN_MS, 11 * HOUR);
});

test("Reel-Tor: Link in bio, kurzer Artikel-Link, fünf Hashtags, Hinweis, Shorts", () => {
  const articleUrl = "https://example.test/blog/roof?lang=en";
  const built = buildReelCaptions({
    lang: "en",
    voiceMode: "generic_tts",
    title: "Keep the roof ready for heavy rain",
    articleUrl,
    notices: notice.en,
    linkPhrase: "Link in bio",
    hashtags: ["#Construction", "#HomeBuilding", "#Renovation", "#Toiture"],
    shortsTag: "#shorts",
    platforms: ["facebook", "instagram", "youtube", "tiktok"],
  });
  const common = {
    lang: "en",
    aiNotice: notice.en.generic,
    bannedWords: ["casino"],
    ownHosts: ["example.test"],
    articleUrl,
    linkPhrase: "Link in bio",
    recentCaptions: [],
  };
  for (const platform of ["facebook", "instagram", "youtube", "tiktok"]) {
    const result = gateReelCaption({ ...common, platform, caption: built[platform] });
    assert.equal(result.ok, true, `${platform} ${JSON.stringify(result)}`);
  }
  assert.equal(built.instagram.includes(articleUrl), false);
  assert.equal(built.tiktok.includes("https://"), false);
  assert.match(built.instagram, /Link in bio/);
  assert.match(built.facebook, new RegExp(articleUrl.replace(/[?]/g, "\\?")));
  assert.match(built.youtube, /#shorts/);
  assert.equal((built.youtube.match(/#[\p{L}\p{N}_]+/gu) ?? []).length <= 5, true);

  const tooMany = `${built.facebook} #Extra #More`;
  assert.equal(gateReelCaption({ ...common, platform: "facebook", caption: tooMany }).ok, false);
  assert.ok(gateReelCaption({ ...common, platform: "instagram", caption: built.facebook }).reasons.includes("link-blocked"));
  assert.ok(gateReelCaption({
    ...common, platform: "instagram", caption: built.instagram.replace("Link in bio", "see profile"),
  }).reasons.includes("link-in-bio"));
  assert.ok(gateReelCaption({
    ...common, platform: "youtube", caption: built.youtube.replace("#shorts", "#video"),
  }).reasons.includes("shorts"));
  assert.ok(gateReelCaption({ ...common, platform: "pinterest", caption: built.facebook }).reasons.includes("platform"));
  assert.ok(gateReelCaption({
    ...common, platform: "facebook", caption: `${built.facebook} casino bonus`,
  }).reasons.includes("banned"));
});

test("Planer setzt die Stimme und lehnt einen Klon auf Französisch ab", () => {
  const base = {
    title: "A dry footing before the rains",
    slug: "dry-footing",
    siteUrl: "https://example.test",
    authorUrl: "https://ndasi.com",
    authorRole: null,
    brandClose: "More on the journal.",
    linkPhrase: "Link in bio",
    hashtags: ["#Construction", "#HomeBuilding", "#Renovation", "#Toiture"],
    shortsTag: "#shorts",
    platforms: ["facebook", "instagram", "youtube", "tiktok"],
    bannedWords: [],
    overlays: ["One step", "The frame", "The roof", "The site", "The note"],
    stockQueries: ["house construction", "roof timber", "concrete foundation", "masonry wall"],
    sceneCount: 5,
    maxAiStills: 1,
    durationMin: 30,
    durationMax: 45,
    cta: "Read the article",
  };
  const english = composeReel({
    ...base,
    lang: "en",
    authorName: "Salomon Owona",
    notices: notice.en,
  });
  assert.equal(english.voiceMode, "generic_tts");
  assert.equal(english.script.length <= 160, true);
  assert.match(english.script, /More on the journal/);
  assert.equal(english.scenes.scenes.filter((scene) => scene.visual.kind === "ai_still").length, 1);
  const local = composeReel({
    ...base,
    lang: "en",
    authorName: "Salomon Owona",
    notices: notice.en,
    articleText: "Keep the outlet clear before the rain.",
    imageContext: "Cameroon and West or Central Africa: local people and local materials.",
  });
  assert.match(local.script, /Keep the outlet clear/);
  const still = local.scenes.scenes.find((scene) => scene.visual.kind === "ai_still");
  assert.match(still.visual.prompt, /Cameroon/);
  assert.equal(still.visual.prompt.includes("no people"), false);
  assert.equal(english.scenes.scenes.length, 5);
  assert.equal(english.status, "planned");
  assert.match(english.captions.facebook, /AI-generated voice/);
  assert.equal(english.captions.facebook.includes("Voice clone"), false);

  const french = composeReel({
    ...base,
    lang: "fr",
    authorName: "Salomon Owona",
    authorRole: null,
    notices: notice.fr,
    linkPhrase: "Lien en bio",
    brandClose: "La suite sur le journal.",
    overlays: ["Une étape", "La structure", "La toiture", "Le chantier", "La note"],
    cta: "Lire l'article",
  });
  assert.equal(french.voiceMode, "generic_tts");
  assert.equal(JSON.stringify(french).includes("clone_salomon"), false);
  assert.match(french.captions.instagram, /Voix générée par une IA/);
  assert.match(french.captions.instagram, /Lien en bio/);

  const director = composeReel({
    ...base,
    lang: "en",
    authorName: "Etuge Lovert",
    authorRole: "Managing director / Gérant",
    notices: notice.en,
  });
  assert.equal(director.voiceMode, "generic_tts");
  assert.match(director.captions.youtube, /AI-generated voice/);
  assert.equal(director.captions.youtube.includes("Voice clone"), false);
});

test("Ergebnis im Testmodus veröffentlicht nichts", () => {
  const claimed = { status: "claimed" };
  const live = applyReelResult(claimed, {
    videoUrl: "https://example.test/reel.mp4",
    coverUrl: "https://example.test/reel.jpg",
    durationSeconds: 36,
    status: "published",
    externalIds: { youtube: "abc123" },
    error: "",
  }, "live");
  assert.equal(live.ok, true);
  assert.equal(live.status, "published");
  assert.equal(live.externalIds.youtube, "abc123");

  const testMode = applyReelResult(claimed, {
    videoUrl: "https://example.test/reel.mp4",
    coverUrl: null,
    durationSeconds: 36,
    status: "published",
    externalIds: { tiktok: "should-drop" },
    error: "bearer secret-token",
  }, "test");
  assert.equal(testMode.ok, true);
  assert.equal(testMode.status, "rendered");
  assert.deepEqual(testMode.externalIds, {});
  assert.equal(JSON.stringify(testMode).includes("secret-token"), false);

  const bad = applyReelResult(claimed, {
    videoUrl: "http://example.test/reel.mp4",
    coverUrl: null,
    durationSeconds: 36,
    status: "rendered",
    externalIds: {},
    error: "",
  }, "live");
  assert.equal(bad.ok, false);
});

test("Claim-Epoche: Meldung nach Lease-Ablauf ohne Re-Claim wird angenommen", () => {
  // Fall vom 25.12.2026 (NHY 21:00): Claim um 21:00, Lease bis 21:30, Render
  // fertig 21:33. Niemand hat den Job neu beansprucht – claimed_at steht noch
  // auf der Claim-Zeit, also ist die Meldung trotz abgelaufener Lease gueltig.
  const claimMs = Date.parse("2026-12-25T20:00:06.000Z");
  assert.equal(claimIsStale(claimMs, "2026-12-25T20:00:06.000Z"), false);
});

test("Claim-Epoche: Meldung nach echtem Re-Claim wird abgelehnt", () => {
  // Nach Lease-Ablauf hat ein neuer Claim die Zeile uebernommen (claimed_at
  // gewechselt). Die Meldung des alten Workers traegt die alte Epoche und ist
  // veraltet – der Doppel-Claim-Schutz bleibt scharf.
  const reclaimedMs = Date.parse("2026-12-25T20:31:00.000Z");
  assert.equal(claimIsStale(reclaimedMs, "2026-12-25T20:00:06.000Z"), true);
  // Zeile ohne claimed_at, aber Worker meldet eine Epoche: Widerspruch, ablehnen.
  assert.equal(claimIsStale(null, "2026-12-25T20:00:06.000Z"), true);
  // Ohne mitgeschickte Epoche (alter Worker) keine Pruefung: bisheriges Verhalten.
  assert.equal(claimIsStale(reclaimedMs, null), false);
});

test("Claim-Epoche: Ergebnis-Parsing behaelt claimedAt und lehnt Muell ab", () => {
  const ok = readReelResult({
    status: "rendered", videoUrl: "https://example.test/reel.mp4", coverUrl: null,
    durationSeconds: 36, externalIds: {}, error: "", claimedAt: "2026-12-25T20:00:06.000Z",
  });
  assert.equal(ok?.claimedAt, "2026-12-25T20:00:06.000Z");
  const missing = readReelResult({
    status: "rendered", videoUrl: "https://example.test/reel.mp4", coverUrl: null,
    durationSeconds: 36, externalIds: {}, error: "",
  });
  assert.equal(missing?.claimedAt, null);
  assert.equal(readReelResult({
    status: "rendered", videoUrl: "https://example.test/reel.mp4", coverUrl: null,
    durationSeconds: 36, externalIds: {}, error: "", claimedAt: "kein-datum",
  }), null);
  assert.equal(readReelResult({
    status: "rendered", videoUrl: "https://example.test/reel.mp4", coverUrl: null,
    durationSeconds: 36, externalIds: {}, error: "", claimedAt: 42,
  }), null);
});

test("Schalter: aus, Testmodus an, Mandantendatei", () => {
  assert.equal(reelsEnabled({}), false);
  assert.equal(reelsEnabled({ REELS_ENABLED: "yes" }), true);
  assert.equal(reelsTestMode({}), true);
  assert.equal(reelsTestMode({ REELS_TEST_MODE: "0" }), false);
  assert.equal(reelsMode({}), "disabled");
  assert.equal(reelsMode({ REELS_ENABLED: "1" }), "test");
  assert.equal(reelsMode({ REELS_ENABLED: "1", REELS_TEST_MODE: "off" }), "live");

  for (const id of ["adtec", "nhy"]) {
    const cfg = loadReelsConfig(id, root);
    assert.equal(cfg.enabled, true);
    assert.deepEqual(cfg.enabledPlatforms, ["facebook", "instagram", "youtube", "tiktok"]);
    assert.deepEqual(cfg.postingSlots, id === "nhy" ? ["11:30", "21:00"] : ["10:30", "18:00"]);
    assert.equal(cfg.timezone, "Europe/Berlin");
    assert.equal(cfg.durationMin, 30);
    assert.equal(cfg.durationMax, 45);
    assert.equal(cfg.sceneCount, 5);
    assert.equal(cfg.maxAiStills, 1);
    assert.equal(cfg.cooldownHours, id === "nhy" ? 9 : 7);
    assert.ok(cfg.cooldownHours * 60 < minSlotGapMinutes(cfg.postingSlots), `${id}: Abstand unter Slot-Abstand`);
    assert.equal(cfg.aiNoticeReview, "approved 2026-12-03");
    assert.equal(cfg.notices.fr.clone, undefined);
    const raw = readFileSync(join(root, "tenants", id, "reels.json"), "utf8");
    assert.equal(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(raw), false);
    assert.equal(/\+\d{7,}/.test(raw), false);
  }
  const doc = readFileSync(join(root, "docs", "REELS.md"), "utf8");
  for (const name of ["REELS_ENABLED", "REELS_TEST_MODE", "CRON_SECRET"]) {
    assert.equal(doc.includes(name), true, name);
  }
  assert.match(doc, /clone_salomon/);
  assert.match(doc, /generic_tts/);
  assert.match(doc, /\/api\/reels\/next/);
  assert.match(doc, /Contabo/);
  const slot = (name) => readFileSync(join(root, "workers/tenant-reels/systemd/slots", name), "utf8");
  assert.match(slot("blog-adtec.conf"), /07:45:00 Europe\/Berlin/);
  assert.match(slot("blog-nhy.conf"), /08:35:00 Europe\/Berlin/);
  assert.match(slot("adtec.conf"), /10:30:00 Europe\/Berlin/);
  assert.match(slot("adtec.conf"), /18:00:00 Europe\/Berlin/);
  assert.match(slot("nhy.conf"), /11:30:00 Europe\/Berlin/);
  assert.match(slot("nhy.conf"), /21:00:00 Europe\/Berlin/);
  const reelTimer = readFileSync(join(root, "workers/tenant-reels/systemd/tenant-reels@.timer"), "utf8");
  assert.match(reelTimer, /disabled/i);
  assert.match(reelTimer, /REELS_TEST_MODE=1/);
  assert.equal(slot("adtec.conf").includes("07:15"), false);
  assert.equal(slot("nhy.conf").includes("21:30"), false);
});

test("Slot-Abstand: kleinster Abstand je Mandant, zyklisch über Mitternacht", () => {
  assert.equal(minSlotGapMinutes(["10:30", "18:00"]), 450); // ADTEC: 7,5 h
  assert.equal(minSlotGapMinutes(["11:30", "21:00"]), 570); // NHY: 9,5 h
  assert.equal(minSlotGapMinutes(["21:00", "11:30"]), 570); // Reihenfolge egal
  assert.equal(minSlotGapMinutes(["23:00", "01:00"]), 120); // Sprung über Mitternacht zählt
});

test("Planung: beide Tages-Slots werden belegt, der zweite wird nicht mehr gefressen", () => {
  // Spiegelt die Cursor-Logik von attachReels (lib/reels-service.ts): Nach
  // jedem vergebenen Slot springt der Cursor um den Abstand minus 1 Sekunde
  // weiter, der nächste Slot ist der erste strikt danach. Mit den alten
  // 11 Stunden landete der zweite Slot immer am Folgetag (Befund NHY
  // 23./24.12.2026: zwei Reels pro Tag erzeugt, nur eines fällig); mit dem
  // Abstand unter dem Slot-Abstand bleibt er am selben Tag.
  const day = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(date);
  for (const id of ["adtec", "nhy"]) {
    const cfg = loadReelsConfig(id, root);
    const cooldownMs = cfg.cooldownHours * HOUR;
    const start = new Date("2026-06-15T04:00:00Z"); // Montag 06:00 Uhr Berlin
    const first = nextSlot(start, cfg.postingSlots, cfg.timezone);
    const second = nextSlot(new Date(first.getTime() + cooldownMs - 1000), cfg.postingSlots, cfg.timezone);
    assert.equal(day(second), day(first), `${id}: zweiter Slot am selben Tag`);
    const third = nextSlot(new Date(second.getTime() + cooldownMs - 1000), cfg.postingSlots, cfg.timezone);
    assert.notEqual(day(third), day(first), `${id}: dritter Slot erst am Folgetag`);
    // Gegenprobe mit dem alten Wert: 11 Stunden hätten den zweiten Slot gefressen.
    const eaten = nextSlot(new Date(first.getTime() + 11 * HOUR - 1000), cfg.postingSlots, cfg.timezone);
    assert.notEqual(day(eaten), day(first), `${id}: 11 h hätten den zweiten Slot übersprungen`);
  }
});

test("Abstand: zweiter Tages-Slot ist fällig, echtes Duplikat bleibt gesperrt", () => {
  // NHY-Bild vom 23./24.12.2026: Slot 1 um 11:30 Uhr Berlin veröffentlicht,
  // Slot 2 um 21:00 Uhr Berlin (9,5 h später) ist geplant und fällig. Mit
  // 11 Stunden Abstand war er nicht beanspruchbar, mit 9 Stunden ist er es.
  const published = {
    id: "one", status: "published", scheduledAt: Date.parse("2026-06-15T09:30:00Z"),
    leaseUntil: null, claimedAt: Date.parse("2026-06-15T09:30:00Z"), publishedAt: Date.parse("2026-06-15T09:30:00Z"),
  };
  const second = {
    id: "two", status: "planned", scheduledAt: Date.parse("2026-06-15T19:00:00Z"),
    leaseUntil: null, claimedAt: null, publishedAt: null,
  };
  const slotTwo = Date.parse("2026-06-15T19:00:00Z");
  assert.equal(selectClaim([published, second], slotTwo, 11 * HOUR), null);
  assert.equal(selectClaim([published, second], slotTwo, 9 * HOUR), "two");
  // Eine Stunde nach der Veröffentlichung bleibt ein weiterer Plan gesperrt:
  // Der Abstand schützt weiter gegen echte Duplikate in kurzer Folge.
  const early = { ...second, id: "early", scheduledAt: Date.parse("2026-06-15T10:30:00Z") };
  assert.equal(selectClaim([published, early], Date.parse("2026-06-15T10:30:00Z"), 9 * HOUR), null);
});

test("Konfiguration: wirksamer Abstand wird aus den Slots abgeleitet, unmögliche Slots abgelehnt", () => {
  const dir = mkdtempSync(join(tmpdir(), "reels-config-"));
  const base = JSON.parse(readFileSync(join(root, "tenants", "adtec", "reels.json"), "utf8"));
  const write = (id, raw) => {
    mkdirSync(join(dir, "tenants", id), { recursive: true });
    writeFileSync(join(dir, "tenants", id, "reels.json"), JSON.stringify(raw));
  };
  // Gespeicherte Obergrenze 11 h (Altstand): wirksam werden 7 h
  // (Slot-Abstand 7,5 h minus 30 Minuten) – der zweite Slot bleibt erreichbar.
  write("cooldowncap", { ...base, cooldownHours: 11 });
  assert.equal(loadReelsConfig("cooldowncap", dir).cooldownHours, 7);
  // Eine Obergrenze unter der Slot-Kappe bleibt unverändert wirksam.
  write("cooldownlow", { ...base, cooldownHours: 5 });
  assert.equal(loadReelsConfig("cooldownlow", dir).cooldownHours, 5);
  // Slots, die keinen positiven Abstand darunter lassen, sind ein Fehler.
  write("cooldownbad", { ...base, postingSlots: ["10:30", "10:45"] });
  assert.throws(() => loadReelsConfig("cooldownbad", dir), /Slot-Abstand/);
});

test("Publish-only: gerenderte Zeile mit Datei geht nach dem Plan, nie in der Sperrzeit", () => {
  // Trocken-Beweis mit dem echten Queue-Bild vom 13.12.2026: Die EN-Zeile des
  // heutigen ADTEC-Beitrags (Slug building-for-business-…) wurde um 14:56
  // als Titelvideo gerendert und steht auf rendered; die FR-Zeile ist
  // planned für Di 16.12. 10:30. Am Mo 14.12. um 10:30 (09:30 UTC) ist der
  // Abstand (11 h ab 13:56 UTC = Sperre bis 00:56 UTC) verstrichen, kein
  // Plan ist fällig – der Durchlauf zieht genau die EN-Zeile, und nur sie,
  // als publishOnly.
  const now = Date.parse("2026-12-14T09:30:00Z");
  const enRendered = {
    id: "en-today", status: "rendered", scheduledAt: now, leaseUntil: null,
    claimedAt: Date.parse("2026-12-13T13:56:00Z"), publishedAt: null, hasVideo: true,
  };
  const frPlanned = {
    id: "fr-next", status: "planned", scheduledAt: Date.parse("2026-12-16T09:30:00Z"),
    leaseUntil: null, claimedAt: null, publishedAt: null, hasVideo: false,
  };
  assert.deepEqual(selectClaimPick([frPlanned, enRendered], now, REEL_COOLDOWN_MS), { id: "en-today", publishOnly: true });
  assert.equal(selectClaim([frPlanned, enRendered], now, REEL_COOLDOWN_MS), "en-today");

  // Ein fälliger Plan gewinnt immer gegen den Publish-only-Durchlauf.
  const duePlanned = { ...frPlanned, id: "due", scheduledAt: now - HOUR };
  assert.deepEqual(selectClaimPick([enRendered, duePlanned], now, REEL_COOLDOWN_MS), { id: "due", publishOnly: false });

  // Ohne gespeicherte Datei kein Publish-only.
  assert.equal(selectClaimPick([{ ...enRendered, hasVideo: false }], now, REEL_COOLDOWN_MS), null);

  // Der Abstand gilt auch für Publish-only: letzte Aktivität vor 2 h sperrt.
  const recent = { ...enRendered, id: "recent", claimedAt: now - 2 * HOUR };
  assert.equal(selectClaimPick([recent], now, REEL_COOLDOWN_MS), null);

  // Zwei gerenderte Zeilen: die zuletzt gerenderte geht zuerst.
  const older = {
    ...enRendered, id: "older", claimedAt: Date.parse("2026-12-12T17:00:00Z"),
    scheduledAt: Date.parse("2026-12-12T09:30:00Z"),
  };
  assert.deepEqual(selectClaimPick([older, enRendered], now, REEL_COOLDOWN_MS), { id: "en-today", publishOnly: true });

  // Eine aktive Ausleihe schlägt Publish-only.
  const held = {
    id: "held", status: "claimed", scheduledAt: now - HOUR, leaseUntil: now + REEL_LEASE_MS,
    claimedAt: now - 1000, publishedAt: null, hasVideo: false,
  };
  assert.deepEqual(selectClaimPick([enRendered, held], now, REEL_COOLDOWN_MS), { id: "held", publishOnly: false });
});
