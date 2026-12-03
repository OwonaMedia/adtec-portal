// Klon nur für diese eine Person und nur auf Englisch. Jeder andere Name und jedes Französisch bleibt eine neutrale Stimme.
export const SALOMON_NAME = "Salomon Owona";

export function voiceMode(authorName: string, lang: string): "clone_salomon" | "generic_tts" {
  if (lang === "en" && authorName.trim() === SALOMON_NAME) return "clone_salomon";
  return "generic_tts";
}
