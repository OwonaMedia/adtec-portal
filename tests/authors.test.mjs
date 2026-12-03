import test from "node:test";
import assert from "node:assert/strict";
import { nextAuthor } from "../lib/authors.ts";
import { articleJsonLd } from "../lib/blog-meta.ts";
import { nextSlot } from "../lib/slots.ts";

const authors = [
  { name: "Salomon Owona", url: "https://ndasi.com", role: null },
  { name: "Managing director", url: null, role: "Managing director / Gérant" },
];

test("Autoren wechseln ab dem letzten gespeicherten Namen", () => {
  assert.equal(nextAuthor(authors, null).name, "Salomon Owona");
  assert.equal(nextAuthor(authors, "unknown").name, "Salomon Owona");
  assert.equal(nextAuthor(authors, "Salomon Owona").name, "Managing director");
  assert.equal(nextAuthor(authors, "Managing director").url, "https://ndasi.com");
});

test("Sendezeiten liegen in Europe/Berlin", () => {
  const winter = nextSlot(new Date("2026-01-15T07:30:00.000Z"), ["09:00", "13:00"], "Europe/Berlin");
  assert.equal(winter.toISOString(), "2026-01-15T08:00:00.000Z");
  const later = nextSlot(new Date("2026-01-15T08:00:00.000Z"), ["09:00", "13:00"], "Europe/Berlin");
  assert.equal(later.toISOString(), "2026-01-15T12:00:00.000Z");
  const summer = nextSlot(new Date("2026-07-15T06:30:00.000Z"), ["09:00", "13:00"], "Europe/Berlin");
  assert.equal(summer.toISOString(), "2026-07-15T07:00:00.000Z");
});

test("JSON-LD nennt den Autor und die URL, wenn sie gesetzt ist", () => {
  const data = articleJsonLd({
    title: "Gutter",
    description: "Drainage",
    url: "https://example.com/blog/gutter?lang=en",
    lang: "en",
    publishedAt: "2026-01-15T08:00:00.000Z",
    image: null,
    authorName: "Salomon Owona",
    authorUrl: "https://ndasi.com",
    authorRole: null,
    publisherName: "Example",
    publisherUrl: "https://example.com",
  });
  assert.equal(data["@type"], "Article");
  assert.equal(data.author.name, "Salomon Owona");
  assert.equal(data.author.url, "https://ndasi.com");
});
