export type Author = {
  name: string;
  url: string | null;
  role: string | null;
};

// Nächster Autor nach dem zuletzt gespeicherten Namen. Ohne Vorgänger der erste Eintrag.
// Unbekannter letzter Name: wieder vorne anfangen, damit die Reihe bestimmt bleibt.
export function nextAuthor(authors: readonly Author[], lastName: string | null): Author {
  if (!authors.length) throw new Error("Autorenliste ist leer");
  if (!lastName) return authors[0];
  const index = authors.findIndex((author) => author.name === lastName);
  if (index < 0) return authors[0];
  return authors[(index + 1) % authors.length];
}
