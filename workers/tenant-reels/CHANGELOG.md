# Changelog: workers/tenant-reels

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
