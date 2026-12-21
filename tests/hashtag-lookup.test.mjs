import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProviders,
  deriveTopicTerms,
  enrichCaption,
  extractCoreTags,
  HashtagMemoryCache,
  makeYouTubeProvider,
} from "../lib/hashtag-lookup.ts";

const NOW = new Date("2026-12-20T12:00:00Z");
const LATER_1H = new Date("2026-12-20T13:00:00Z");

const IG_CAPTION = [
  "Strong roofing for Buea homes",
  "Link in bio",
  "#roofing #construction",
  "AI-generated content (images, voice and music)",
].join("\n");

function hashtagLine(caption) {
  for (const line of caption.split("\n")) {
    const toks = line.split(/\s+/).filter(Boolean);
    if (toks.length && toks.every((t) => t.startsWith("#"))) return line;
  }
  return "";
}

const noCache = { providers: [], cache: null, now: NOW, lang: "en" };

test("Provider-Tags gefiltert, Kern-Tags zuerst, Kanal-Limit gilt", async () => {
  const provider = {
    name: "youtube",
    fn: async () => ["#roofingrepair", "#fyp", "#viral", "#gardening",
      "#roofingcameroon", "#follow4follow", "#constructionroofing",
      "#roofingtips", "#roofingextra"],
  };
  const { caption, info } = await enrichCaption(IG_CAPTION, "instagram", ["roofing"],
    extractCoreTags(IG_CAPTION), { ...noCache, providers: [provider] });
  assert.equal(info.source, "youtube");
  assert.equal(info.reason, "ok");
  assert.deepEqual(info.tags, ["#roofing", "#construction", "#roofingrepair",
    "#roofingcameroon", "#constructionroofing"]);
  assert.equal(hashtagLine(caption), info.tags.join(" "));
  assert.ok(caption.includes("AI-generated content")); // KI-Hinweis byte-identisch
});

test("Kein Provider konfiguriert: statisch mit Grund no_provider", async () => {
  const { caption, info } = await enrichCaption(IG_CAPTION, "instagram", ["roofing"],
    extractCoreTags(IG_CAPTION), noCache);
  assert.equal(caption, IG_CAPTION);
  assert.equal(info.source, "static");
  assert.equal(info.reason, "no_provider");
});

test("Provider-Fehler: nur der Ausnahme-Name landet im Ergebnis, nie die Meldung", async () => {
  const provider = {
    name: "youtube",
    fn: async () => { throw new Error("GET https://example.test/?key=SECRETKEY123 failed"); },
  };
  const { caption, info } = await enrichCaption(IG_CAPTION, "instagram", ["roofing"],
    extractCoreTags(IG_CAPTION), { ...noCache, providers: [provider] });
  assert.equal(caption, IG_CAPTION);
  assert.equal(info.source, "static");
  assert.equal(info.reason, "provider_error");
  assert.deepEqual(info.providerErrors, ["youtube:Error"]);
  assert.ok(!JSON.stringify(info).includes("SECRETKEY123"));
});

test("Leere Provider-Antwort: Grund no_candidates", async () => {
  const provider = { name: "youtube", fn: async () => [] };
  const { info } = await enrichCaption(IG_CAPTION, "instagram", ["roofing"],
    extractCoreTags(IG_CAPTION), { ...noCache, providers: [provider] });
  assert.equal(info.source, "static");
  assert.equal(info.reason, "no_candidates");
});

test("Kandidaten ohne Themen-Treffer: Grund all_filtered", async () => {
  const provider = { name: "youtube", fn: async () => ["#gardening", "#cookingtips"] };
  const { info } = await enrichCaption(IG_CAPTION, "instagram", ["roofing"],
    extractCoreTags(IG_CAPTION), { ...noCache, providers: [provider] });
  assert.equal(info.source, "static");
  assert.equal(info.reason, "all_filtered");
});

test("Cache-Treffer innerhalb von 24 h: Quelle cache, Provider laeuft nicht erneut", async () => {
  let calls = 0;
  const provider = { name: "youtube", fn: async () => { calls += 1; return ["#roofingrepair"]; } };
  const cache = new HashtagMemoryCache();
  const core = extractCoreTags(IG_CAPTION);
  await enrichCaption(IG_CAPTION, "instagram", ["roofing"], core,
    { providers: [provider], cache, now: NOW, lang: "en" });
  const { info } = await enrichCaption(IG_CAPTION, "instagram", ["roofing"], core,
    { providers: [provider], cache, now: LATER_1H, lang: "en" });
  assert.equal(calls, 1);
  assert.equal(info.source, "cache");
  assert.equal(info.reason, "cache_hit");
});

test("YouTube-Caption endet mit #shorts, Facebook-Limit ist 3", async () => {
  const provider = { name: "youtube", fn: async () => ["#roofingrepair", "#roofingcameroon", "#roofingtips"] };
  const yt = await enrichCaption("Roofing tips\n#roofing", "youtube", ["roofing"],
    ["#roofing"], { ...noCache, providers: [provider] });
  assert.equal(yt.info.tags.at(-1), "#shorts");
  assert.ok(yt.info.tags.length <= 5);
  const fb = await enrichCaption(IG_CAPTION, "facebook", ["roofing"],
    extractCoreTags(IG_CAPTION), { ...noCache, providers: [provider] });
  assert.equal(fb.info.tags.length, 3);
});

test("YouTube-Provider liest snippet.tags der Suchtreffer (Fake-Fetch)", async () => {
  const fetchFn = async (url) => {
    if (url.includes("/search?")) {
      return { ok: true, json: async () => ({ items: [{ id: { videoId: "v1" } }, { id: { videoId: "v2" } }] }) };
    }
    return {
      ok: true,
      json: async () => ({
        items: [
          { snippet: { tags: ["roof repair", "construction cameroon"] } },
          { snippet: { tags: ["roof repair", "gardening"] } },
        ],
      }),
    };
  };
  const provider = makeYouTubeProvider("TESTKEY", fetchFn);
  const tags = await provider.fn(["roofing"], "en");
  assert.deepEqual(tags, ["#roofrepair", "#constructioncameroon", "#gardening"]);
});

test("buildProviders: ohne Key leer, mit Key genau der YouTube-Provider", () => {
  const fetchFn = async () => { throw new Error("unused"); };
  assert.deepEqual(buildProviders({}, fetchFn), []);
  const providers = buildProviders({ YOUTUBE_API_KEY: "k" }, fetchFn);
  assert.equal(providers.length, 1);
  assert.equal(providers[0].name, "youtube");
});

test("Themen-Begriffe aus Titel und Slug-Tokens, Stoppwoerter raus", () => {
  const terms = deriveTopicTerms("The best roofing guide for your home", ["roof-repair-buea"]);
  assert.ok(terms.includes("roofing") && terms.includes("guide"));
  assert.ok(!terms.includes("the") && !terms.includes("your"));
  assert.ok(terms.includes("roof") && terms.includes("buea"));
});
