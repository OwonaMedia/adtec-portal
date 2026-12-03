import test from "node:test";
import assert from "node:assert/strict";
import { gateArticle } from "../lib/caption-gate.ts";
import { noticeForAuthor } from "../lib/caption-gate.ts";
import {
  brandIssue,
  completeDraft,
  draftFailure,
  draftFromModel,
  DRAFT_LIMITS,
  generationPrompt,
  trimAtWord,
  withImageContext,
} from "../lib/content-gen.ts";
import { loadSocialConfig } from "../lib/social-config.ts";
import { PLATFORMS } from "../lib/social-env.ts";
import { pickTopic, TOPIC_ATTEMPT_LIMIT } from "../lib/topic-source.ts";

const cfg = loadSocialConfig(process.env.TENANT_ID || "adtec");

function longSeo() {
  const piece = "rainwater ";
  let text = "";
  while (text.length < 170) text += piece;
  text = text.slice(0, 163);
  assert.equal(text.length, 163);
  assert.equal(text.endsWith(" "), false);
  return text;
}

function captions() {
  return Object.fromEntries(PLATFORMS.map((platform) => [platform, {
    en: "Clear the gutter before the rain so water leaves the wall.",
    fr: "Nettoyez la gouttière avant la pluie pour que l'eau quitte le mur.",
  }]));
}

function blog(seo) {
  return {
    en: {
      title: "Gutter",
      excerpt: "Keep the outlet clear.",
      bodyMd: "A dry roof detail keeps water off the wall. ".repeat(4),
      seoTitle: "Gutter",
      seoDescription: seo,
    },
    fr: {
      title: "Gouttière",
      excerpt: "Gardez la sortie libre.",
      bodyMd: "Un détail de toiture sèche garde l'eau loin du mur. ".repeat(3),
      seoTitle: "Gouttière",
      seoDescription: seo,
    },
  };
}

test("zu lange SEO-Beschreibung wird an der Wortgrenze gekürzt", () => {
  const seo = longSeo();
  const draft = draftFromModel({
    categorySlug: cfg.categories[0].slug,
    imagePrompt: "A house frame in daylight",
    blog: blog(seo),
    captions: captions(),
  }, cfg);
  assert.ok(draft);
  for (const lang of ["en", "fr"]) {
    const cut = draft.blog[lang].seoDescription;
    assert.ok(cut.length <= DRAFT_LIMITS.seoDescription);
    assert.ok(cut.length > 0);
    assert.equal(seo.startsWith(cut), true);
    assert.equal(seo[cut.length], " ");
    assert.equal(cut.includes("…"), false);
    assert.equal(trimAtWord(seo, 160), cut);
  }
  const prompt = generationPrompt("Roof", "Keep water out.", cfg, "https://example.test", "NHY Construction");
  assert.match(prompt, /English blog\.en limits:.*seoTitle <= 70.*seoDescription <= 160/);
  assert.match(prompt, /French blog\.fr limits:.*seoTitle <= 70.*seoDescription <= 160/);
  assert.match(prompt, /NHY Construction/);
  assert.match(prompt, /Cameroon/);
  const picture = withImageContext("A timber roof in daylight", cfg.imageContext);
  assert.ok(picture.length <= 400);
  assert.match(picture, /Cameroon/);
  assert.match(picture, /timber roof/);
});

function namedDraft(company) {
  const model = {
    categorySlug: cfg.categories[0].slug,
    blog: blog("Short outlet."),
    captions: captions(),
  };
  for (const lang of ["en", "fr"]) {
    model.blog[lang].excerpt = `${model.blog[lang].excerpt} ${company}`;
    model.blog[lang].bodyMd = `${model.blog[lang].bodyMd} ${company}`;
  }
  for (const platform of Object.keys(model.captions)) {
    model.captions[platform].en = `${model.captions[platform].en} ${company}`;
    model.captions[platform].fr = `${model.captions[platform].fr} ${company}`;
  }
  return model;
}

test("der Firmenname muss im Text stehen, eine falsche Elision auch", async () => {
  const company = "NHY Construction";
  const missing = draftFromModel(namedDraft("ADTEC Construction"), cfg);
  assert.equal(brandIssue(missing, company), "en.body.brand");
  const present = draftFromModel(namedDraft(company), cfg);
  assert.equal(brandIssue(present, company), null);
  present.blog.fr.bodyMd = `d'NHY Construction hält das Dach. ${present.blog.fr.bodyMd}`;
  assert.equal(brandIssue(present, company), "fr.elision");
  const calls = [];
  const fetchImpl = async () => {
    calls.push(1);
    const model = calls.length === 1 ? namedDraft("ADTEC Construction") : namedDraft(company);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(model) } }] }), { status: 200 });
  };
  const result = await completeDraft("Write it.", cfg, { DEEPSEEK_API_KEY: "test-key-1" }, fetchImpl, company);
  assert.equal(calls.length, 2);
  assert.equal(result.reason, null);
  assert.match(result.draft.blog.fr.bodyMd, /NHY Construction/);
});

test("leerer Text und Preis bleiben abgelehnt", () => {
  const model = {
    categorySlug: cfg.categories[0].slug,
    blog: blog("Short outlet."),
    captions: captions(),
  };
  model.blog.en.bodyMd = "Too short.";
  assert.equal(draftFromModel(model, cfg), null);
  assert.equal(draftFailure(model, cfg), "en.body");
  const notice = noticeForAuthor(cfg.aiNotice.en, cfg.authors[0].name);
  const text = `${blog("Short outlet.").en.bodyMd}\nThe price is 10.\n\n${notice}`;
  const gate = gateArticle({
    lang: "en",
    text,
    aiNotice: notice,
    bannedWords: cfg.bannedWords,
    linkPolicy: "none",
    ownHosts: [],
  });
  assert.equal(gate.ok, false);
  assert.ok(gate.reasons.includes("price"));
});

test("ein ungültiger Entwurf wird einmal neu angefragt", async () => {
  const calls = [];
  const fetchImpl = async (_url, init) => {
    calls.push(JSON.parse(init.body).messages.at(-1).content);
    const model = calls.length === 1
      ? { categorySlug: cfg.categories[0].slug, blog: blog("Short outlet."), captions: captions() }
      : {
        categorySlug: cfg.categories[0].slug,
        blog: blog("Short outlet."),
        captions: captions(),
      };
    if (calls.length === 1) model.blog.en.bodyMd = "Too short.";
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(model) } }] }), { status: 200 });
  };
  const env = { DEEPSEEK_API_KEY: "test-key-1" };
  const once = await completeDraft("Write the article.", cfg, env, fetchImpl);
  assert.equal(once.calls, 2);
  assert.ok(once.draft);
  assert.equal(once.reason, null);
  assert.match(calls[1], /invalid \(en\.body\)/);

  const stuck = [];
  const alwaysShort = async () => {
    stuck.push(1);
    const model = { categorySlug: cfg.categories[0].slug, blog: blog("Short outlet."), captions: captions() };
    model.blog.en.bodyMd = "Too short.";
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(model) } }] }), { status: 200 });
  };
  const twice = await completeDraft("Write the article.", cfg, env, alwaysShort);
  assert.equal(stuck.length, 2);
  assert.equal(twice.draft, null);
  assert.equal(twice.reason, "en.body");
});

test("offene Themen vor wiederholbaren Fehlern, höchstens drei Versuche", () => {
  const open = { status: "open", source: "site", createdAt: 5, attempts: 0, note: null, title: "open" };
  const manual = { status: "open", source: "manual", createdAt: 9, attempts: 0, note: null, title: "manual" };
  const failed = { status: "error", source: "site", createdAt: 1, attempts: 0, note: "generation failed", title: "old" };
  const format = { status: "error", source: "site", createdAt: 2, attempts: 2, note: "format", title: "format" };
  const spent = { status: "error", source: "site", createdAt: 0, attempts: TOPIC_ATTEMPT_LIMIT, note: "format", title: "spent" };
  assert.equal(pickTopic([open, failed, manual]).title, "manual");
  assert.equal(pickTopic([open, failed]).title, "open");
  assert.equal(pickTopic([format, failed, spent]).title, "old");
  assert.equal(pickTopic([spent]), null);
  assert.equal(pickTopic([format]).title, "format");
});
