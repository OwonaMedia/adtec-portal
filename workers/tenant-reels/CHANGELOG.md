# Changelog: workers/tenant-reels

## 0.3.1 (2026-12-13)
- Publish-only-Durchlauf für schon gerenderte Reels: Meldet das Portal eine Zeile mit `publishOnly`, lädt der Worker die gespeicherte Datei herunter und veröffentlicht sie, ohne neu zu rendern (Befund: In der Portal-Queue eines Mandanten blieben erzeugte Reels auf `rendered` stehen und wurden nie geteilt, weil die Auswahl nur `planned`/`claimed` ausgab – auch das Titelvideo vom 13.12.). Plattformen mit vorhandener externer ID werden übersprungen (kein Doppel-Post; der gemeinsame FB/IG-Block wird schon bei einer vorhandenen ID eines der beiden Kanäle gesperrt), ein Kanal-Fehler lässt die anderen unberührt, und im Testmodus eines Mandanten wird weder geladen noch gepostet. Bleibt der Durchlauf ohne neue IDs, meldet der Worker weiter `rendered` – die Zeile wird beim nächsten freien Slot erneut versucht; ein Download-Fehler meldet `failed`.

## Unreleased (2026-12-13)
- Neu: Intro/Outro-Branding (Feature-Flag `TR_BRANDING_ENABLED`, Default AUS, je Mandant getrennt schaltbar). Neues Modul `tenant_reels/branding.py`: Nach allen Reel-Gates (Dauer-Gate 30–45 s und LABEL_GUARD urteilen weiter über das reine Reel) legt der Worker das Klang-Logo (Sting) über die ersten Sekunden – Reel-Ton darunter um `TR_BRANDING_DUCK_DB` (Default 10 dB) abgesenkt –, blendet das Logo-Eckzeichen (`bug.png`, oben links, Default 3 s) ein und hängt das Portrait-Outro per Concat an; ausgeliefert wird Reel + Outro. Assets liegen serverseitig im Branding-Verzeichnis des Mandanten (`TR_BRANDING_DIR`, Default `<erstes TR_ASSET_DIRS>/branding`) mit festen Dateinamen (`bug.png`, `sting.wav`/`sting.mp3`, `outro-portrait.mp4`) – keine Mandanten-Namen oder -Assets im geteilten Code. Fail-closed wie die anderen Guards: Flag an + Asset fehlt/kaputt = Job-Fehler `BRANDING_*` statt still unmarkiert auszuliefern. Ergebnis-JSON führt einen `branding`-Block (enabled/applied, Reel- und Final-Dauer); das Portal-Ergebnis-Schema bleibt unverändert. Geteilter Code → alle Mandanten; Aktivierung je Mandant ist ein eigener Schritt (Assets auf den Server + Flag in dessen Env, Rollout über die Ringe).
- Fix Kokoro-Sprach-Code: `_kokoro()` übergibt dem NDASI-Wrapper jetzt immer `--lang` passend zur Job-Sprache (EN `en-us`, FR `fr-fr`). Ohne das Argument phonemiserte der Wrapper mit seinem Default `fr-fr` – englische Voiceovers klangen französisch und waren unverständlich (Beleg: EN-Reel `e5ce5d31`, 13.12.2026, ASR-Kauderwelsch). Der `voice_status` führt den Code mit (`ok kokoro am_michael lang=en-us`), damit der Nachweis je Lauf vollständig ist. Piper-Pfad und NDASI-Wrapper unverändert. Geteilter Code → alle Mandanten.

## 0.3.0 (2026-12-13)
- Langformat-Pilot (Entscheidung Firmin 13.12.2026, Format: `LONGFORM.md`, Pilot-Plan im Mandanten-Verzeichnis `tenants/<id>/docs/LONGFORM_PILOT.md`): Neues Modul `tenant_reels/longform.py` rendert Säulen-Videos (16:9, 8–15 Min., Kapitel) aus eigenständigen Episoden-Dateien (JSON) — EN/FR je eigene Vertonung mit den Tenant-Stimmen aus 0.2.0 (EN Kokoro am_michael, FR Piper upmc pierre), Skript-Grundlage ist die Portal-Wissensbasis des Mandanten. Render-only: Das Modul veröffentlicht nie und nutzt bewusst NICHT die Portal-Reel-Queue (deren Claim-Logik gibt `rendered`-Zeilen nie wieder aus — eine Säule würde dort nie gepostet); stattdessen wird ein `publish_plan` (YouTube-Premiere per `publishAt`, Facebook Page-Video-Upload) als Datei geschrieben, dessen Ausführung ein eigener freizugebender Schritt bleibt. Harte Regeln wie bei den Reels: KI-Hinweis eingebrannt + per OCR geprüft (16:9-LABEL_GUARD), Mandantentrennung (Episoden-Tenant muss zur Env passen; Episoden-Dateien liegen im Mandanten-Verzeichnis `tenants/<id>/longform/`), keine erfundenen Zahlen — `[[FIGURES_PENDING]]`-Marker im Skript blockieren die Produktions-Validierung, bis der Mandant sie füllt. CLI neu: `longform-check` (Validierung + Dauer-Schätzung) und `longform-render`. Episode 1 des Piloten (Kosten-Gespräch, EN+FR) liegt beim Mandanten bei; ihre zwei Zahlen-Marker sind offen, ein Produktions-Render ist damit aktuell absichtlich nicht möglich. Geteilter Code (Worker), Inhalte nur beim Piloten-Mandanten. Kein Deploy, kein Timer — Merge/Deploy eigene Gos.

## 0.2.3 (2026-12-12)
- LABEL_GUARD, drittes Element (Folge-Fix zu 0.2.2, gleicher Auftrag): Der OCR-Ausschnitt ist jetzt exakt die Label-Platte (`LABEL_PLATE`) statt der vollen Bildbreite. Beleg aus dem Rollout: Ein echter Mandanten-Pipeline-Render mit der Pflaster-Schlussszene (Test-Job `fake-fr-paving-0003`) fiel mit 0.2.2 weiter durch – im Vollbreiten-Ausschnitt las Tesseract nichts, im Platten-Ausschnitt das volle Label (die unabgedunkelte Textur außerhalb der Platte zerlegt die Seiten-Segmentierung). Mit Platten-Ausschnitt besteht die gesamte Beleg-Batterie: Fehl-Video `b25ec731` (2/2 + 2/2), Pipeline-Render (2/2 + 2/2), alle 4 Label-Texte auf der Pflaster-Szene, Gegenprobe geschwärzt weiter 0 Treffer. Schwelle und Fail-Closed-Verhalten unverändert.

## 0.2.2 (2026-12-12)
- Fix LABEL_GUARD-Fehlalarm (OCR-Falsch-Negativ, Beleg: Mandanten-Job `b25ec731`, 12.12. 11:30): Der KI-Hinweis war sichtbar korrekt eingebrannt, aber `verify_label` erkannte ihn im End-Frame nicht – das FR-Label „Voix générée par IA" liefert nur 2 Prüfwörter, Tesseract lief ohne Sprachwahl (nur `eng` installiert) und las „generee" statt „générée" (Akzentverlust → kein Treffer), dazu zerlegte eine helle Pflaster-Textur durch die 60 %-Platte die OCR-Segmentierung. Neu: akzent-unempfindlicher Abgleich (NFKD-Normalisierung auf erwarteten Wörtern UND OCR-Text) + sprachpassende Tesseract-Wahl (`fra+eng` für FR-Labels, sobald die `fra`-Daten installiert sind; auf dem Server ist aktuell nur `eng` vorhanden, dort trägt die Normalisierung) + OCR liest den Ausschnitt in zwei Vergrößerungen (2× und 3×, der bessere Wert zählt – die Ausbeute ist auf hellen Texturen skalenempfindlich: FR-Label las nur bei 3×, EN-Label auf derselben Textur nur bei 2×) + Bindestrich-Teile zählen als Prüfwort („AI-generated" liest die OCR als „ai generated" – die verbundene Form allein träfe nie). Parameter-Test mit allen 4 Label-Texten auf der Pflaster-Szene des Fehl-Jobs: alle bestehen; ein fehlender Hinweis ergibt bei beiden Vergrößerungen 0 Treffer. Schwelle unverändert (≥ Hälfte, mind. 1, beide Frames Pflicht) – ein wirklich fehlender Hinweis ergibt weiterhin 0 Treffer und fällt durch (Gegenprobe mit geschwärzter Label-Zeile belegt). Geteilter Code → alle Mandanten.

## 0.2.1 (2026-12-11)
- Fix Stimmen-Nachweis: `credit_line` wertet bei benannter Engine nur noch den Synthese-Status aus (die Stimme, die wirklich gesprochen hat). Vorher brachte der immer mitgereichte FR-Modellpfad (`cfg.piper_model_fr`) den UPMC-Piper-Nachweis auch in englische Kokoro-Captions (Beleg: Test-Render 11.12.2026, `voice_status` „ok kokoro am_michael", Caption mit Piper-Credit). Der Pfad bleibt Fallback für Status-Angaben ohne Engine (Alt-Aufrufer; bestehende Tests unverändert grün).

## 0.2.0 (2026-12-11)
- Kein Stimmklon mehr: `clone_salomon` ist entfernt (Portal + Worker). Der Klon wurde nie gesprochen – der Worker hat NDASIs `synthesize_voice` aufgerufen, das nur generische Stimmen spricht –, aber Caption und eingebrannter Hinweis haben „Voice clone of Salomon Owona" behauptet (Beleg: Tenant-Reel 11.12.2026, Tonspur Kokoro `af_heart`). Alte Zeilen mit `clone_salomon` werden beim Abholen abgelehnt.
- Stimmen im NDASI-Stand (männlich): EN Kokoro `am_michael` (Apache 2.0, Default `TR_KOKORO_VOICE_EN`), FR Piper `fr_FR-upmc-medium`, Sprecher `pierre` (CC BY-SA 4.0, `TR_PIPER_MODEL_FR` + `TR_PIPER_SPEAKER_FR=1`). Engine-Reihenfolge bei `auto`: EN Kokoro zuerst, FR Piper zuerst. Der genaue Stimmen-Nachweis hängt der Worker zur Laufzeit an die Captions an.
- Deploy-Reihenfolge (eigene Gos nötig): 1) NDASI-Deploy mit der upmc-Modelldatei (`/opt/piper/voices/fr_FR-upmc-medium.onnx`, piper-tts >= 1.5 – Tenant-Venv hat 1.8.0), 2) Worker-Code deployen + Server-Env (`TR_GENERIC_VOICE_ENGINE=auto`, `TR_PIPER_MODEL_FR`, `TR_PIPER_SPEAKER_FR=1`), 3) Portal-PR mergen. Social bleibt aus (Testmodus an, kein Live-Posten).

## 0.1.8 (2026-12-11)
- tenant-blog@: log the /api/jobs/blog response body (first 2000 chars) together with the HTTP code in the journal instead of discarding it, so a 200 with generated:0 is visible. No behaviour change: exit code, slots and secrets unchanged.

## 0.1.7 (2026-12-03)
- Blog timers: adtec 07:45, nhy 08:35 Europe/Berlin. Reel timers: adtec 10:30 and 18:00, nhy 11:30 and 21:00. Installed disabled. Reel test mode stays on until REELS_TEST_MODE=0.

## 0.1.6 (2026-12-03)
- Music is generated through owona-music (`POST /reel/audio/generate` on 127.0.0.1:8001), the same path as the NDASI/OM reels: own/allowed library, not stock or third-party tracks. A unique seed is always sent so beds are not bit-identical. Genre, mood and tempo rotate (afrobeats / amapiano / hiphop, recent-N 10, no same genre twice in a row). Generation is deferred during NDASI/OM reel windows. Voice is ducked over the bed (default 12 dB). `MCP_API_TOKEN` is required for a real bed; the sine pad stays a test-mode last resort.

## 0.1.5 (2026-12-03)
- French Piper voice `fr_FR-mls-medium` (CC BY 4.0, trained from scratch on OpenSLR 94 / MLS): when this voice speaks, every platform caption and the portal result (`voiceCredit`, `captions`) get the credit line `Voix : Piper fr_FR-mls (MLS, CC BY 4.0)`. `TR_PIPER_SPEAKER_FR` (default 0) is passed to Piper.

## 0.1.4 (2026-12-03)
- Piper: `TR_PIPER_BIN` (venv binary). A public-domain English voice can be configured with `TR_PIPER_MODEL_EN`. No official French Piper voice is CC0/public-domain for the full training chain; `TR_PIPER_MODEL_FR` stays empty until one is approved.

## 0.1.3 (2026-12-03)
- Staggered slots (SCHEDULE.md) as timer drop-ins, global lock for the tenants, disabled blog-call units tenant-blog@.

## 0.1.2 (2026-12-03)
- Cover and layout like the NDASI/OM reels: cover = opening frame with hook (lower third, first 4.2 s) and AI notice box on top; only the end card branding is per tenant.

## 0.1.1 (2026-12-03)
- Fix: cover frame is taken mid-scene (not inside a crossfade).

## 0.1.0 (2026-12-03)
- New: reel worker for the Bauportal tenants (tenant A, tenant B). Test mode is the default (`REELS_TEST_MODE=1`): rendering only, no posting, no social API calls, no report to the portal.
- Portal client for `GET /api/reels/next` (204/404/empty = no job, retry on 5xx) and `POST /api/reels/:id/result`.
- ffmpeg render 1080x1920, 30 fps, 30-45 s, 5 scenes (stock/local assets, at most 1 FLUX image, off by default), music from owona-music, AI notice burned in at start and end, end card, -14 LUFS.
- Hard voice rule in code (`voice_policy.py`): clone_salomon only for author "Salomon Owona" AND lang "en"; directors (Etuge Lovert, Ronald Akwo Ghong) never; everything else neutral AI voice. `is_ai_generated` and `containsSyntheticMedia` always set.
- Quiet-hours guard 00:30-07:00 Europe/Berlin; systemd units for slots 07:15 and 19:00 (shipped disabled).
- Unit tests for the voice rule, the portal client, the guards and a render smoke test (own pytest workflow for this path only).
- Contract (docs/REELS.md, portal PR #3): `claim()` reads `mode` (disabled = do nothing) and `reel`; result is posted as `videoUrl`, `coverUrl`, `durationSeconds`, `status` (rendered|published|failed), `externalIds`, `error`. Portal `voiceMode` is only a hint, the voice rule is decided locally. Lease (30 min) is checked before and after rendering; late jobs are reported as failed. Local `REELS_TEST_MODE` always beats portal `live`. Failed jobs are always reported; rendered jobs only with `TR_REPORT_IN_TEST_MODE=1` or live. Contract tests with a mock HTTP server.

