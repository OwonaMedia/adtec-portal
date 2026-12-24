import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFutureTopicPrompt,
  FUTURE_CATEGORY,
  FUTURE_TOPIC_POOL,
  futureQuota,
  mergeTopicBatch,
} from "../lib/future-topics.ts";
import { topicsFromModel } from "../lib/topic-source.ts";

const topic = (title, category = "planning") => ({
  title,
  brief: "A short writer brief without numbers.",
  category,
  sourceKey: "site:services.html",
});

test("Quote: etwa jeder dritte Beitrag, mindestens einer, nur mit future-Kategorie", () => {
  assert.equal(futureQuota(10, true), 3);
  assert.equal(futureQuota(9, true), 3);
  assert.equal(futureQuota(3, true), 1);
  assert.equal(futureQuota(10, false), 0);
  assert.equal(futureQuota(2, true), 0);
});

test("Pool: Baufirmen-Bezug, keine Preise, keine Garantie-Versprechen", () => {
  assert.ok(FUTURE_TOPIC_POOL.length >= 12);
  const keys = new Set(FUTURE_TOPIC_POOL.map((entry) => entry.key));
  assert.equal(keys.size, FUTURE_TOPIC_POOL.length);
  for (const entry of FUTURE_TOPIC_POOL) {
    assert.ok(entry.theme.length > 3);
    assert.ok(entry.angle.length > 20);
    assert.doesNotMatch(`${entry.theme} ${entry.angle}`, /\b(price|prices|cost|costs|fee|fees|€|\$|fcfa|xaf|guarantee|guaranteed)\b/i);
  }
});

test("Prompt: erzwingt future-Kategorie, Ausblick-Formulierung und Quellenbindung", () => {
  const prompt = buildFutureTopicPrompt(
    [{ key: "site:services.html", heading: "House construction", text: "We build houses." }],
    ["site:services.html"],
    3,
  );
  assert.match(prompt, new RegExp(`category must always be "${FUTURE_CATEGORY}"`));
  assert.match(prompt, /Exactly 3 topics/);
  assert.match(prompt, /outlook/);
  assert.match(prompt, /Do not invent statistics/);
  assert.match(prompt, /3D-printed houses/);
  assert.match(prompt, /Solar power and battery storage/);
});

test("Zusammenfuehrung: Quote wird auch ohne Zukunfts-Themen im Haupt-Batch gefuellt", () => {
  const main = Array.from({ length: 10 }, (_, i) => topic(`Practical topic number ${i + 1}`));
  const future = [1, 2, 3].map((i) => topic(`Future topic number ${i}`, FUTURE_CATEGORY));
  const merged = mergeTopicBatch(main, future, 10, futureQuota(10, true));
  assert.equal(merged.length, 10);
  assert.equal(merged.filter((item) => item.category === FUTURE_CATEGORY).length, 3);
});

test("Simulierte Verteilung: ueber 30 Batches bleibt der Zukunfts-Anteil bei 25-40 %", () => {
  let futureCount = 0;
  let total = 0;
  for (let batch = 0; batch < 30; batch += 1) {
    const main = Array.from({ length: 10 }, (_, i) => topic(`Batch ${batch} practical ${i}`));
    const future = [1, 2, 3].map((i) => topic(`Batch ${batch} future ${i}`, FUTURE_CATEGORY));
    const merged = mergeTopicBatch(main, future, 10, futureQuota(10, true));
    futureCount += merged.filter((item) => item.category === FUTURE_CATEGORY).length;
    total += merged.length;
  }
  const share = futureCount / total;
  assert.ok(share >= 0.25 && share <= 0.4, `Anteil ${share}`);
});

test("Modell-Antworten: nur future-Kategorie mit gueltigem sourceKey kommt durch", () => {
  const parsed = topicsFromModel(
    {
      topics: [
        { title: "Drone surveying before you build", brief: "How drones map a plot.", category: "future", sourceKey: "site:services.html" },
        { title: "Future topic with wrong category", brief: "Some brief text here.", category: "planning", sourceKey: "site:services.html" },
        { title: "Future topic with invented price", brief: "It will cost 5000 FCFA soon.", category: "future", sourceKey: "site:services.html" },
      ],
    },
    { categories: [FUTURE_CATEGORY], sourceKeys: ["site:services.html"], batchSize: 3 },
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].category, FUTURE_CATEGORY);
});
