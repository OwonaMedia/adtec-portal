import test from "node:test";
import assert from "node:assert/strict";
import {
  dedupeTopics,
  diffSources,
  extractTenantSources,
  hashSections,
  knowledgeBundle,
  preferManual,
  shouldRefresh,
  titlesCollide,
  topicsFromModel,
} from "../lib/topic-source.ts";
import { proposeSiteTopics } from "../lib/topic-refresh.ts";

const root = new URL("..", import.meta.url).pathname;
const pages = ["index.html", "services.html", "about.html", "faq.html", "portfolio.html"];

test("Seiten beider Mandanten liefern Leistungen ohne Kontaktzeilen", () => {
  for (const id of ["adtec", "nhy"]) {
    const sources = extractTenantSources(id, root, pages);
    const keys = sources.map((source) => source.key);
    assert.ok(keys.includes("site:services.html"));
    assert.ok(keys.includes("site:index.html"));
    const headings = sources.flatMap((source) => source.sections.map((section) => section.heading));
    assert.ok(headings.includes("House construction"));
    assert.ok(headings.includes("House renovations"));
    assert.ok(headings.some((heading) => heading.includes("Commercial") && heading.includes("business buildings")));
    const blob = sources.map((source) => source.sections.map((section) => `${section.heading} ${section.text}`).join("\n")).join("\n");
    assert.equal(blob.includes("@"), false);
    assert.equal(/\+\d{6,}/.test(blob), false);
    const services = sources.find((source) => source.key === "site:services.html");
    assert.equal(hashSections(services.sections), services.hash);
    assert.equal(extractTenantSources(id, root, ["services.html"])[0].hash, services.hash);
  }
});

test("ein geänderter Hash oder zu wenig offene Themen löst die Nachfüllung aus", () => {
  const first = diffSources([], [{ key: "site:services.html", hash: "abc" }]);
  assert.deepEqual(first.changed, ["site:services.html"]);
  assert.equal(shouldRefresh({ anyChange: first.any, openCount: 10, minOpen: 3 }), true);
  const same = diffSources(
    [{ key: "site:services.html", hash: "abc" }],
    [{ key: "site:services.html", hash: "abc" }],
  );
  assert.equal(same.any, false);
  assert.equal(shouldRefresh({ anyChange: same.any, openCount: 4, minOpen: 3 }), false);
  assert.equal(shouldRefresh({ anyChange: false, openCount: 2, minOpen: 3 }), true);
  const removed = diffSources([{ key: "site:old.html", hash: "abc" }], []);
  assert.deepEqual(removed.removed, ["site:old.html"]);
  assert.equal(shouldRefresh({ anyChange: true, openCount: 9, minOpen: 3, force: false }), true);
});

test("Dubletten, Preise und unbekannte Quellen fallen weg, manuelle Themen zuerst", () => {
  assert.equal(titlesCollide("House construction basics", "House construction basics"), true);
  const kept = dedupeTopics(
    [
      { title: "House construction basics", brief: "Walls and a roof." },
      { title: "A quiet site morning", brief: "How a day on site starts." },
    ],
    ["House construction basics"],
  );
  assert.deepEqual(kept.map((item) => item.title), ["A quiet site morning"]);
  const parsed = topicsFromModel({
    topics: [
      { title: "Check the roof slope", brief: "Water should leave the surface.", category: "roof", sourceKey: "site:services.html" },
      { title: "A cheap price list", brief: "The fee is low.", category: "roof", sourceKey: "site:services.html" },
      { title: "Unknown page idea", brief: "This page is not a source.", category: "roof", sourceKey: "site:missing.html" },
      { title: "Wrong category idea", brief: "This category is not allowed.", category: "legal", sourceKey: "site:services.html" },
    ],
  }, { categories: ["roof"], sourceKeys: ["site:services.html"], batchSize: 10 });
  assert.deepEqual(parsed.map((item) => item.title), ["Check the roof slope"]);
  const picked = preferManual([
    { source: "site", createdAt: 1, title: "from the site" },
    { source: "manual", createdAt: 9, title: "from the owner" },
  ]);
  assert.equal(picked.title, "from the owner");
  const bundle = knowledgeBundle([
    { lang: "en", title: "Our fee", body: "Ask us for the cost." },
    { lang: "en", title: "House construction notes", body: "A wall needs a straight line." },
  ]);
  assert.equal(bundle.key, "knowledge");
  assert.deepEqual(bundle.sections.map((section) => section.heading), ["House construction notes"]);
});

test("ohne Modellschlüssel kommen keine Themen und es gibt keinen Abruf", async () => {
  let called = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    called = true;
    throw new Error("fetch");
  };
  try {
    const topics = await proposeSiteTopics({
      sections: [{ key: "site:services.html", heading: "House construction", text: "Walls and a roof." }],
      categories: ["structure"],
      batchSize: 10,
      existingTitles: [],
      env: {},
    });
    assert.deepEqual(topics, []);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});
