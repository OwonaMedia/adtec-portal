// Reine Logik des Chat-Assistenten (ohne Datenbank). Das Kundennummern-Praefix kommt aus der Mandantenkonfiguration.
import { acceptedCustomerPrefixes, isAcceptedCustomerNo } from "./customer-no";
import { tenant } from "./tenant";

export type ALang = "en" | "fr";

export const norm = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9+\-\s/]/g, " ").replace(/\s+/g, " ").trim();

export type Cmd =
  | { t: "help" } | { t: "status" } | { t: "tasks" } | { t: "documents" } | { t: "project" } | { t: "billing" } | { t: "appointments" } | { t: "permit" } | { t: "contact" } | { t: "mycode" } | { t: "logout" } | { t: "human" }
  | { t: "link"; customerNo: string; code: string } | { t: "link_help" } | { t: "yes" } | { t: "no" } | { t: "none" };

function prefixes(): string[] {
  const brand = tenant();
  const accepted = acceptedCustomerPrefixes(brand.customerNoPrefix, brand.legacyCustomerNoPrefixes);
  if (!accepted.length) throw new Error("customerNoPrefix ungueltig");
  return accepted;
}

export function parseCmd(raw: string): Cmd {
  const t = norm(raw.replace(/^\//, ""));
  const body = prefixes().join("|").toLowerCase();
  const link = new RegExp(`^(?:link|lier|connexion|login)\\s+((?:${body})-\\d{6})\\s+(\\d{8})$`).exec(t);
  if (link) return { t: "link", customerNo: link[1].toUpperCase(), code: link[2] };
  if (/^(link|lier|connexion|login)$/.test(t)) return { t: "link_help" };
  if (/^(help|aide|start|menu|\?)$/.test(t)) return { t: "help" };
  if (/^(status|statut|etat)$/.test(t)) return { t: "status" };
  if (/^(tasks|taches|aufgaben)$/.test(t)) return { t: "tasks" };
  if (/^(documents|docs)$/.test(t)) return { t: "documents" };
  if (/^(project|projet|projekt)$/.test(t)) return { t: "project" };
  if (/^(invoices|invoice|billing|factures|facture|devis|rechnungen)$/.test(t)) return { t: "billing" };
  if (/^(appointments|appointment|rdv|rendez-vous|termine)$/.test(t)) return { t: "appointments" };
  if (/^(permit|permis|baugenehmigung|genehmigung)$/.test(t)) return { t: "permit" };
  if (/^(contact|kontakt)$/.test(t)) return { t: "contact" };
  if (/^(code|mycode|mon code)$/.test(t)) return { t: "mycode" };
  if (/^(logout|deconnexion|abmelden)$/.test(t)) return { t: "logout" };
  if (/^(human|agent|conseiller|mitarbeiter|person)$/.test(t)) return { t: "human" };
  if (/^(yes|oui|ja|y)$/.test(t)) return { t: "yes" };
  if (/^(no|non|nein|n)$/.test(t)) return { t: "no" };
  return { t: "none" };
}

export const isCustomerNo = (s: string) => isAcceptedCustomerNo(s, prefixes());

export type Entry = { id: string; title: string; keywords: string; body: string };

const STOPWORDS = new Set(["the", "a", "an", "of", "to", "is", "are", "do", "you", "i", "we", "my", "for", "and", "or", "in", "on", "what", "how", "can",
  "le", "la", "les", "un", "une", "des", "de", "du", "et", "ou", "je", "vous", "nous", "est", "que", "quel", "quelle", "comment", "pour", "en", "sur"]);

// Trefferwert: Wortuebereinstimmung mit Stichwoertern (2 Punkte) und Titel (1 Punkt). Unter der Schwelle: kein Treffer.
export function matchKnowledge(question: string, entries: Entry[]): Entry | null {
  const words = norm(question).split(" ").filter((w) => w.length > 2 && !STOPWORDS.has(w));
  if (!words.length) return null;
  let best: { e: Entry; score: number } | null = null;
  for (const e of entries) {
    const kw = new Set(norm(e.keywords).split(" "));
    const title = new Set(norm(e.title).split(" "));
    let score = 0;
    for (const w of words) score += kw.has(w) ? 2 : title.has(w) ? 1 : 0;
    if (score >= 2 && (!best || score > best.score)) best = { e, score };
  }
  return best ? best.e : null;
}

// Sprache aus dem Text schaetzen (Messenger liefert keine Sprache). Im Zweifel Englisch.
export function guessLang(text: string): ALang {
  const w = norm(text).split(" ");
  const fr = ["bonjour", "salut", "merci", "je", "vous", "nous", "est", "quel", "quelle", "comment", "prix", "devis", "aide", "oui", "non", "pour", "avez", "votre", "svp"];
  return w.filter((x) => fr.includes(x)).length >= 1 && !w.includes("the") ? "fr" : "en";
}

// Gesetzliche Pruefungsfrist laut ungeprueftem Quelltext: 45 Tage ab Einreichung (Orientierung, keine Rechtsauskunft).
export function permitReviewEnd(submittedOn: string): string {
  const d = new Date(`${submittedOn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 45);
  return d.toISOString().slice(0, 10);
}
