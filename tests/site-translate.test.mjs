import test from "node:test";
import assert from "node:assert/strict";
import { readTranslation, translateText, translationPrompt } from "../lib/site-translate.ts";

const reply = (content, ok = true) => async () => ({
  ok,
  status: ok ? 200 : 500,
  text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
});
const env = { DEEPSEEK_API_KEY: "test-key" };

test("Prompt nennt Richtung, Regeln und den Text als JSON-String", () => {
  const p = translationPrompt('Hello "world"', "en", "fr");
  assert.match(p, /from English to French/);
  assert.match(p, /company and place names/);
  assert.ok(p.includes('Text: "Hello \\"world\\""'));
  assert.match(translationPrompt("Bonjour", "fr", "en"), /from French to English/);
});

test("Antwort des Modells wird wie eine Eingabe geprueft", () => {
  assert.equal(readTranslation({ text: "  Bonjour\nle monde " }, "Hello world"), "Bonjour le monde");
  assert.equal(readTranslation({ text: "" }, "Hello"), null);
  assert.equal(readTranslation({ text: 5 }, "Hello"), null);
  assert.equal(readTranslation(null, "Hello"), null);
  assert.equal(readTranslation({ text: "x".repeat(300) }, "Hi"), null);
  assert.equal(readTranslation({ text: "a\u0000b" }, "ab"), null);
});

test("translateText liefert die Uebersetzung aus der Modellantwort", async () => {
  const out = await translateText("Hello", "en", "fr", env, reply('{"text": "Bonjour"}'));
  assert.equal(out, "Bonjour");
});

test("ohne Schluessel, bei Fehler oder Muell kommt null", async () => {
  assert.equal(await translateText("Hello", "en", "fr", {}, reply('{"text": "Bonjour"}')), null);
  assert.equal(await translateText("Hello", "en", "fr", env, reply('{"text": "Bonjour"}', false)), null);
  assert.equal(await translateText("Hello", "en", "fr", env, reply("not json")), null);
  assert.equal(await translateText("Hello", "en", "fr", env, async () => { throw new Error("offline"); }), null);
});
