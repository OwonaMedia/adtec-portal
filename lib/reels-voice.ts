// Kein Stimmklon mehr (entfernt 11.12.2026): Der Tenant-Worker hat den Klon nie
// selbst gesprochen. Er hat NDASIs reels.synthesize_voice aufgerufen, das seit
// den NDASI-PRs #1/#2 nur noch generische KI-Stimmen spricht (EN Kokoro,
// FR Piper). Die alte voice_mode "clone_salomon" hat deshalb in Caption und
// eingebranntem Hinweis eine Stimme behauptet, die nie zu hören war (Beleg:
// Tenant-Reel 11.12.2026, voice_status "ok kokoro af_heart", Label "clone").
// Jede Zeile ist jetzt generic_tts; die Stimme wählt der Worker aus der
// tatsächlich laufenden Engine (EN Kokoro am_michael, FR Piper pierre).
export function voiceMode(_authorName: string, _lang: string): "generic_tts" {
  return "generic_tts";
}
