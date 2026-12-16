import test from "node:test";
import assert from "node:assert/strict";
import { completeJson, draftFromModel, generateImage, imageCredentialSets, imagesConfigured, llmConfigured, parseModelJson } from "../lib/content-gen.ts";
import { loadSocialConfig } from "../lib/social-config.ts";
import { PLATFORMS } from "../lib/social-env.ts";

test("ohne Schlüssel bleibt die Erzeugung stumm", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; throw new Error("called"); };
  assert.equal(llmConfigured({}), false);
  assert.equal(imagesConfigured({}), false);
  assert.equal(await completeJson("hi", {}, fetchImpl), null);
  assert.equal(await generateImage("a house", {}, fetchImpl), null);
  assert.equal(calls, 0);
});

test("Modell-JSON wird gelesen und ein unvollständiger Entwurf verworfen", () => {
  const cfg = loadSocialConfig("adtec");
  const fenced = parseModelJson('```json\n{"ok":true}\n```');
  assert.equal(fenced.ok, true);
  const captions = Object.fromEntries(PLATFORMS.map((platform) => [platform, {
    en: "Clear the gutter before the rain.\n\nGenerated with AI.",
    fr: "Nettoyez la gouttière avant la pluie.\n\nGénéré avec une IA.",
  }]));
  if (captions.pinterest) {
    captions.pinterest = {
      en: "Check the gutter\nClear the outlet before the rain.\n\nGenerated with AI.",
      fr: "Vérifier la gouttière\nDégagez la sortie avant la pluie.\n\nGénéré avec une IA.",
    };
  }
  const draft = draftFromModel({
    categorySlug: cfg.categories[0].slug,
    imagePrompt: "A house frame in daylight",
    blog: {
      en: { title: "Gutter", excerpt: "Keep the outlet clear.", bodyMd: "A".repeat(90), seoTitle: "Gutter", seoDescription: "Outlet" },
      fr: { title: "Gouttière", excerpt: "Gardez la sortie libre.", bodyMd: "B".repeat(90), seoTitle: "Gouttière", seoDescription: "Sortie" },
    },
    captions,
  }, cfg);
  assert.equal(draft.categorySlug, cfg.categories[0].slug);
  assert.equal(draftFromModel({ categorySlug: "missing" }, cfg), null);
});

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(40).fill(1)]);

function imageResponse() {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => (name === "content-type" ? "image/png" : null) },
    arrayBuffer: async () => PNG_BYTES.buffer,
    text: async () => "",
  };
}

function errorResponse(status) {
  return {
    ok: false,
    status,
    headers: { get: () => "application/json" },
    arrayBuffer: async () => new ArrayBuffer(0),
    text: async () => "{}",
  };
}

test("Zugangspaare werden gesammelt, validiert und entdoppelt", () => {
  const env = {
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_API_TOKEN: "token-one-123456",
    CLOUDFLARE_ACCOUNT_ID_2: "b".repeat(32),
    CLOUDFLARE_API_TOKEN_2: "token-two-123456",
    CLOUDFLARE_ACCOUNT_ID_3: "a".repeat(32),
    CLOUDFLARE_API_TOKEN_3: "token-three-123456",
    CLOUDFLARE_ACCOUNT_ID_4: "kein-hex-wert",
    CLOUDFLARE_API_TOKEN_4: "token-four-123456",
    CLOUDFLARE_ACCOUNT_ID_5: "c".repeat(32),
  };
  assert.deepEqual(imageCredentialSets(env).map((s) => s.account), ["a".repeat(32), "b".repeat(32)]);
  assert.equal(imagesConfigured({ CLOUDFLARE_ACCOUNT_ID_3: "d".repeat(32), CLOUDFLARE_API_TOKEN_3: "token-x-123456" }), true);
});

test("Bild-Erzeugung wechselt bei 429 auf das naechste Konto", async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    return url.includes("a".repeat(32)) ? errorResponse(429) : imageResponse();
  };
  const env = {
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_API_TOKEN: "token-one-123456",
    CLOUDFLARE_ACCOUNT_ID_2: "b".repeat(32),
    CLOUDFLARE_API_TOKEN_2: "token-two-123456",
  };
  const image = await generateImage("a house", env, fetchImpl);
  assert.equal(image?.contentType, "image/png");
  assert.equal(seen.length, 2);
  assert.ok(seen[1].includes("b".repeat(32)));
});

test("Bild-Erzeugung gibt erst auf, wenn alle Konten fehlschlagen", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return errorResponse(429); };
  const env = {
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_API_TOKEN: "token-one-123456",
    CLOUDFLARE_ACCOUNT_ID_2: "b".repeat(32),
    CLOUDFLARE_API_TOKEN_2: "token-two-123456",
  };
  assert.equal(await generateImage("a house", env, fetchImpl), null);
  assert.equal(calls, 2);
});
