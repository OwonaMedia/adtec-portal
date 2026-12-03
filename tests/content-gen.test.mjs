import test from "node:test";
import assert from "node:assert/strict";
import { completeJson, draftFromModel, generateImage, imagesConfigured, llmConfigured, parseModelJson } from "../lib/content-gen.ts";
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
