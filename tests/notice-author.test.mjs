import test from "node:test";
import assert from "node:assert/strict";
import { nextAuthor } from "../lib/authors.ts";
import { applyAuthorNotice, gateArticle, gateCaption, noticeForAuthor } from "../lib/caption-gate.ts";
import { renderMarkdown, safeHtml } from "../lib/markdown.ts";
import { loadSocialConfig } from "../lib/social-config.ts";

const root = new URL("..", import.meta.url).pathname;
const ids = ["adtec", "nhy"];

test("Hinweis nennt den zugewiesenen Autor und sperrt einen leeren Namen", () => {
  for (const id of ids) {
    const social = loadSocialConfig(id, root);
    const first = nextAuthor(social.authors, null);
    const second = nextAuthor(social.authors, first.name);
    assert.equal(first.name, social.authors[0].name);
    assert.equal(second.name, social.authors[1].name);
    assert.notEqual(first.name, second.name);
    for (const author of [first, second]) {
      const other = author.name === first.name ? second.name : first.name;
      for (const lang of ["en", "fr"]) {
        const notice = noticeForAuthor(social.aiNotice[lang], author.name);
        const expected = lang === "en"
          ? `Written by AI, assisted by ${author.name}`
          : `Rédigé par une IA, assisté par ${author.name}`;
        assert.equal(notice, expected);
        assert.equal(notice.includes(other), false);
        const body = applyAuthorNotice(
          `A dry roof detail keeps water off the wall.\n\n${social.aiNotice[lang]}`,
          social.aiNotice[lang],
          author.name,
        );
        assert.equal(body.includes(notice), true);
        assert.equal(body.includes("{author}"), false);
        const html = safeHtml(renderMarkdown(body));
        assert.equal(html.includes(author.name), true);
        assert.equal(html.includes("{author}"), false);
        const gate = gateArticle({
          lang,
          text: `Roof detail\n${body}`,
          aiNotice: notice,
          bannedWords: [],
          linkPolicy: "none",
          ownHosts: [],
        });
        assert.equal(gate.ok, true, `${id} ${lang} ${author.name}`);
      }
    }
    assert.equal(noticeForAuthor(social.aiNotice.en, " "), "");
    const refused = gateArticle({
      lang: "en",
      text: applyAuthorNotice("A dry roof detail keeps water off the wall.", social.aiNotice.en, ""),
      aiNotice: noticeForAuthor(social.aiNotice.en, ""),
      bannedWords: [],
      linkPolicy: "none",
      ownHosts: [],
    });
    assert.equal(refused.ok, false);
    assert.ok(refused.reasons.includes("notice"));
    const leftover = gateCaption({
      platform: "facebook",
      lang: "en",
      caption: `A dry roof detail keeps water off the wall.\n\n${social.aiNotice.en}`,
      aiNotice: social.aiNotice.en,
      bannedWords: [],
      linkPolicy: "none",
      ownHosts: [],
      recentCaptions: [],
    });
    assert.equal(leftover.ok, false);
    assert.ok(leftover.reasons.includes("notice"));
  }
});
