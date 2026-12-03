import test from "node:test";
import assert from "node:assert/strict";
import { gateArticle, gateCaption, pinterestParts } from "../lib/caption-gate.ts";

const notice = "Generated with AI.";

function caption(extra = "Clear the gutter outlet before heavy rain so water leaves the wall.") {
  return `${extra}\n\n${notice}`;
}

function gate(overrides = {}) {
  return gateCaption({
    platform: "facebook",
    lang: "en",
    caption: caption(),
    aiNotice: notice,
    bannedWords: ["casino"],
    linkPolicy: "none",
    ownHosts: ["example.com"],
    recentCaptions: [],
    ...overrides,
  });
}

test("sauberer Text besteht das Tor", () => {
  const result = gate();
  assert.equal(result.ok, true);
});

test("Bau-Satz ohne Preis oder Heilversprechen besteht", () => {
  const result = gate({ caption: caption("A construction note about roof drainage and a dry wall.") });
  assert.equal(result.ok, true);
});

test("fehlender Hinweis, Preis, Heilversprechen, Sperrwort und leerer Text fallen durch", () => {
  assert.equal(gate({ caption: "Clear the gutter outlet before heavy rain so water leaves the wall." }).ok, false);
  assert.ok(gate({ caption: "Clear the gutter outlet before heavy rain so water leaves the wall." }).reasons.includes("notice"));
  assert.ok(gate({ caption: caption("The price is 10.") }).reasons.includes("price"));
  assert.ok(gate({ caption: caption("This product will cure damp walls.") }).reasons.includes("medical"));
  assert.ok(gate({ caption: caption("This reads like a casino offer for the site.") }).reasons.includes("banned"));
  assert.ok(gate({ caption: "" }).reasons.includes("empty"));
  assert.ok(gate({ aiNotice: "" }).reasons.includes("notice"));
});

test("Länge, Hashtags, Links und Duplikat sind plattformscharf", () => {
  assert.ok(gate({ platform: "instagram", caption: `${"word ".repeat(500)}\n\n${notice}` }).reasons.includes("length"));
  const tags = Array.from({ length: 11 }, (_, i) => `#Tag${i}`).join(" ");
  assert.ok(gate({ caption: caption(tags) }).reasons.includes("hashtags"));
  assert.ok(gate({ caption: caption("See https://evil.example/a for the detail.") }).reasons.includes("link-blocked"));
  assert.equal(gate({
    linkPolicy: "own-site",
    caption: caption("See https://example.com/blog/post for the detail."),
  }).ok, true);
  assert.ok(gate({
    linkPolicy: "own-site",
    caption: caption("See https://evil.example/a for the detail."),
  }).reasons.includes("link-offsite"));
  const text = caption();
  assert.ok(gate({ recentCaptions: [text] }).reasons.includes("duplicate"));
  assert.ok(gate({ platform: "telegram" }).reasons.includes("platform"));
});

test("Pinterest: Titel 100, Beschreibung 500", () => {
  const body = `Clear the gutter outlet before heavy rain so water leaves the wall.\n\n${notice}`;
  const ok = gate({ platform: "pinterest", caption: `Check the gutter\n${body}` });
  assert.equal(ok.ok, true);
  const longTitle = gate({ platform: "pinterest", caption: `${"T".repeat(101)}\n${body}` });
  assert.equal(longTitle.ok, false);
  assert.ok(longTitle.reasons.includes("title"));
  const longBody = `${"word ".repeat(120)}\n\n${notice}`;
  assert.ok(longBody.length > 500);
  const over = gate({ platform: "pinterest", caption: `Check the gutter\n${longBody}` });
  assert.equal(over.ok, false);
  assert.ok(over.reasons.includes("length"));
  const parts = pinterestParts(`Check the gutter\n${body}`);
  assert.equal(parts.title, "Check the gutter");
  assert.ok(parts.description.includes(notice));
  assert.ok(parts.description.length <= 500);
});

test("Blogtext sperrt Preis und lässt einen normalen Text durch", () => {
  const article = `Roof drainage\n\n${caption("Leave a clear fall to the outlet and keep the gutter free of leaves.")}`;
  assert.equal(gateArticle({
    lang: "en", text: article, aiNotice: notice, bannedWords: ["casino"], linkPolicy: "none", ownHosts: [],
  }).ok, true);
  const priced = gateArticle({
    lang: "en", text: `${article}\nThe price is 10.`, aiNotice: notice, bannedWords: [], linkPolicy: "none", ownHosts: [],
  });
  assert.equal(priced.ok, false);
  assert.ok(priced.reasons.includes("price"));
});
