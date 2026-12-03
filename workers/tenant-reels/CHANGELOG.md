# Changelog: workers/tenant-reels

## 0.1.0 (2026-12-03)
- New: reel worker for the Bauportal tenants (ADTEC, NHY). Test mode is the default (`REELS_TEST_MODE=1`): rendering only, no posting, no social API calls, no report to the portal.
- Portal client for `GET /api/reels/next` (204/404/empty = no job, retry on 5xx) and `POST /api/reels/:id/result`.
- ffmpeg render 1080x1920, 30 fps, 30-45 s, 5 scenes (stock/local assets, at most 1 FLUX image, off by default), music from owona-music, AI notice burned in at start and end, end card, -14 LUFS.
- Hard voice rule in code (`voice_policy.py`): clone_salomon only for author "Salomon Owona" AND lang "en"; directors (Etuge Lovert, Ronald Akwo Ghong) never; everything else neutral AI voice. `is_ai_generated` and `containsSyntheticMedia` always set.
- Quiet-hours guard 00:30-07:00 Europe/Berlin; systemd units for slots 07:15 and 19:00 (shipped disabled).
- Unit tests for the voice rule, the portal client, the guards and a render smoke test (own pytest workflow for this path only).
