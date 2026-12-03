// Erkennt die Ersetzungsfehler qu'/d' vor einem Namen, der mit einem Konsonanten beginnt.
// Die Texte selbst werden nicht erzeugt: jede Sprache steht vollständig in der Mandantenkonfiguration.
const VOWEL = /^[aeiouyàâäéèêëîïôöùûü]/i;

export function frenchElisionBugs(name: string, text: string): string[] {
  if (!name || VOWEL.test(name)) return [];
  const bugs: string[] = [];
  for (const mark of ["'", "’"]) {
    if (text.includes(`qu${mark}${name}`)) bugs.push(`qu${mark}${name}`);
    if (text.includes(`d${mark}${name}`)) bugs.push(`d${mark}${name}`);
  }
  return bugs;
}
