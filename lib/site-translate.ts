// Übersetzt einen geänderten Webseitentext in die andere Sprache. Nutzt dasselbe Modell wie der
// Blog (DEEPSEEK_API_KEY). Ohne Schlüssel oder bei einem Fehler kommt null zurück.
import { completeJson } from "./content-gen";
import type { FetchLike } from "./social-adapters";
import { checkText, MAX_TEXT } from "./site-content-core";

export type SiteLang = "en" | "fr";
const NAME: Record<SiteLang, string> = { en: "English", fr: "French" };

export function translationPrompt(text: string, from: SiteLang, to: SiteLang): string {
  return [
    `Translate this website text from ${NAME[from]} to ${NAME[to]}.`,
    "Keep company and place names, numbers, units, symbols and punctuation style unchanged.",
    "Same meaning, same tone and about the same length. Add no claims and no explanation.",
    "Plain text on one line, no markdown, no HTML, no quotation marks around the result.",
    'Return one JSON object: {"text": "<translation>"}.',
    `Text: ${JSON.stringify(text)}`,
  ].join("\n");
}

// Prüft die Antwort des Modells wie eine Eingabe des Owners.
export function readTranslation(model: unknown, source: string, max = MAX_TEXT): string | null {
  if (!model || typeof model !== "object") return null;
  const raw = (model as { text?: unknown }).text;
  if (typeof raw !== "string") return null;
  const checked = checkText(raw, max);
  if (!checked.ok) return null;
  // Ein Ergebnis, das viel länger ist als die Vorlage, ist meist eine Erklärung statt einer Übersetzung.
  if (checked.value.length > source.length * 3 + 40) return null;
  return checked.value;
}

export async function translateText(
  text: string,
  from: SiteLang,
  to: SiteLang,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: FetchLike,
): Promise<string | null> {
  const model = await completeJson(translationPrompt(text, from, to), env, fetchImpl);
  return readTranslation(model, text);
}
