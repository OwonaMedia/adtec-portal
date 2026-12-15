# tenant-reels

Reel worker for the Bauportal tenants (tenant A `adtec.ndasi.com`, tenant B `nhy.ndasi.com`), modelled on the NDASI reels
(`/opt/ndasi-content`) without touching them. One env file per tenant (`/etc/tenant-reels/<tenant>.env`, mode 600).

```
python -m tenant_reels check        --env-file /etc/tenant-reels/adtec.env
python -m tenant_reels run          --env-file ...            # scheduled: quiet guard, GET next, render, (report)
python -m tenant_reels render-fake  --env-file ... --job fixtures/jobs/en_salomon.json --samples-dir DIR
```

## Safety defaults
- `REELS_TEST_MODE=1` is the default and only an explicit `0`/`false` turns it off. In test mode: no post, no public copy, no
  portal report (unless `TR_REPORT_IN_TEST_MODE=1`), FLUX off, synthetic music fallback only if owona-music is unavailable.
- Voice (`voice_policy.py`): kein Stimmklon mehr (entfernt 11.12.2026 – der Klon wurde nie gesprochen, NDASIs Code spricht nur generische Stimmen, das Label war falsch). Jede Stimme ist eine neutrale KI-Stimme im NDASI-Stand: EN Kokoro `am_michael` (Apache 2.0, Default `TR_KOKORO_VOICE_EN`), FR Piper `fr_FR-upmc-medium`, Sprecher `pierre` (CC BY-SA 4.0, `TR_PIPER_MODEL_FR` + `TR_PIPER_SPEAKER_FR=1`). Engine-Reihenfolge bei `auto`: EN Kokoro zuerst, FR Piper zuerst. Without an engine the reel has music only and the notice reads "AI-generated content (images and music)".
- AI notice always burned in (first and last 3 s, verified by OCR/pixel check, otherwise the job fails);
  `is_ai_generated` and `containsSyntheticMedia` always set.
- Forbidden voice engines (audiobook rule): F5, XTTS, Fish, Edge. Not used here.
- Quiet window 00:30-07:00 Europe/Berlin is checked in `run`.

## Live hashtag lookup (publish step)
Just before posting, `publish.py` runs `tenant_reels/hashtag_lookup.py` over each platform caption: only the hashtag line (the line consisting solely of #-tokens) may be replaced - title, link/"Link in bio" line and the AI notice stay byte-identical. The portal's own tags come first; provider tags fill up to the channel limit (facebook 3, instagram 5, tiktok 5, youtube 4 plus `#shorts` at the end). Provider tags must be hashtag-safe, topically matching and not on the built-in blocklist (`#fyp`, `#viral`, `#follow4follow`, ...). Topic terms come from the reel title plus the job's keyword/slug tokens.
- Providers (stdlib `urllib`, 3 s timeout each, sequential): `youtube_search` is active only when `YOUTUBE_API_KEY` is set (YouTube Data API: search -> `snippet.tags` of the hits). `ig_hashtag_search` is active only when `HASHTAG_IG_SEARCH=1` AND a Facebook token + Instagram user id are configured; it needs Meta's **Instagram Public Content Access** feature (App Review + Business Verification), so it is OFF by default.
- Cache: `hashtag_cache.json` in `TR_WORK_DIR`, key `<lang>|<topic-slug>`, TTL 24 h; a cache hit means no provider calls. A missing/corrupt cache is ignored.
- Fallback (hard rule): any exception or timeout in the lookup keeps the original caption (`source="static"`); posting never fails because of the lookup. `publish()` returns the outcome as `hashtag_lookup` (`{platform: {"tags": [...], "source": "youtube|ig|cache|static"}}`); the worker logs it in its result - the portal result schema is unchanged.

## Job (portal -> worker)
Portal reel per docs/REELS.md: `id`, `lang`, `voiceMode` (hint only), `script` (<=160), `scenes`, `captions`, `authorName`, `blogPath`, `leaseUntil`, `branding`.

## Result (worker -> portal)
`videoUrl`, `coverUrl` (https), `durationSeconds`, `status` (rendered|published|failed), `externalIds`, `error`.
`is_ai_generated`, `containsSyntheticMedia`, `voice_mode`.

## Environment variables (per tenant)
| Name | Required | Purpose |
|---|---|---|
| TENANT_ID | yes | `adtec` or `nhy` |
| PORTAL_BASE_URL | yes (run) | portal origin, e.g. https://adtec.ndasi.com |
| CRON_SECRET | yes (run) | Bearer for `/api/reels/*` |
| REELS_TEST_MODE | no (default 1) | 1 = never post |
| TR_REPORT_IN_TEST_MODE | no (0) | send the result to the portal even in test mode |
| TR_BRAND_NAME, TR_SITE_URL | no | end card text |
| TR_WORK_DIR | no | work/jobs dir |
| TR_PUBLIC_DIR, TR_PUBLIC_BASE_URL | live only | public copy of video/cover and its URL |
| TR_TZ | no (Europe/Berlin) | quiet-hours zone |
| TR_REEL_SECONDS | no (40) | 30-45 |
| TR_SCENES | no (5) | 3-8 |
| TR_ASSET_DIRS | no | colon list of local stock/asset dirs |
| PEXELS_API_KEY | optional | Pexels stock photos |
| TR_AI_IMAGES, TR_AI_MAX | no (0 / 1) | FLUX scene on/off, hard cap 1 |
| CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN | optional | FLUX (costs tokens) |
| MCP_API_TOKEN, TR_MUSIC_URL | token required for a real bed | owona-music on 127.0.0.1:8001, same generate path as NDASI/OM |
| TR_MUSIC_GENRE, TR_MUSIC_LOCK_GENRE | no | lock one genre only if lock=1; default is a rotation of afrobeats / amapiano / hiphop |
| TR_MUSIC_TIMEOUT, TR_MUSIC_RECENT_N, TR_MUSIC_HISTORY, TR_MUSIC_IGNORE_BUSY | no | 180 s / last 10 variants / per-tenant history / skip NDASI/OM busy windows |
| TR_DUCK_DB, TR_VOICE_OVER_BED_LU, TR_VOICE_LEAD_S | no | duck the bed under speech (12 dB, +1 LU, 0.4 s lead) |
| TR_ALLOW_SYNTH_MUSIC | no | allow the generated pad (default: only in test mode) |
| TR_GENERIC_VOICE_ENGINE | no (auto) | auto, kokoro, piper, none |
| TR_PIPER_MODEL_EN, TR_PIPER_MODEL_FR, TR_PIPER_BIN, TR_PIPER_SPEAKER_FR, TR_PIPER_SPEAKER_EN | optional | Piper .onnx paths; binary (default piper on PATH, use the worker venv binary in production, piper-tts >= 1.5 für upmc); speaker id (FR: 1 = pierre, Default 0 wäre jessica) |
| TR_KOKORO_PYTHON, TR_KOKORO_MODEL, TR_KOKORO_VOICES, TR_KOKORO_VOICE_FR, TR_KOKORO_VOICE_EN, TR_KOKORO_SCRIPT | optional | Kokoro (EN-Default `am_michael`, Apache 2.0; Script = NDASI-Kokoro-Wrapper, generisch) |
| TR_SOCIAL_DIR | no | OM poster scripts dir |
| TR_BRANDING_ENABLED | no (0) | intro/outro branding: sound logo (sting) + logo bug over the start, portrait outro at the end. Assets are server-side files, never repo content |
| TR_BRANDING_DIR | no | branding asset dir (default: `<first TR_ASSET_DIRS entry>/branding`) holding `bug.png`, `sting.wav` (or `sting.mp3`), `outro-portrait.mp4` |
| TR_BRANDING_BUG_SECONDS, TR_BRANDING_DUCK_DB | no (3 / 10) | bug visibility at the start; how far the reel track ducks below the sting |

Branding runs after all reel guards (the 30-45 s duration gate and LABEL_GUARD
judge the pure reel), and the delivered file is reel + outro. With the flag ON
but an asset missing, the job fails with a `BRANDING_*` error instead of
silently delivering an unbranded reel. Per-tenant asset state (file names,
SHA-256, activation contract) is recorded in `tenants/<id>/branding.json`;
activation per tenant = copy the assets into the branding dir + set
`TR_BRANDING_ENABLED=1` in that tenant's env file (rollout over the rings).
| FACEBOOK_PAGE_ID, FACEBOOK_PAGE_ACCESS_TOKEN, INSTAGRAM_BUSINESS_ACCOUNT_ID | live | Facebook/Instagram |
| YT_TOKEN_FILE | live, optional | YouTube token file of this tenant |
| YT_CLIENT_ID, YT_CLIENT_SECRET | live, optional | OAuth client credentials of this tenant; publish_env passes them to post_youtube.py so it can refresh the access token (without them YouTube uploads fail ~1 h after the token file was written) |
| YOUTUBE_API_KEY | optional | enables the YouTube hashtag-lookup provider (no key = provider off) |
| HASHTAG_IG_SEARCH | no (0) | 1 = enable the IG hashtag-lookup provider (also needs FB token + IG user id; requires Meta Instagram Public Content Access) |
| TR_COOLDOWN_HOURS | no (11) | min hours between posts |
| TR_HTTP_TIMEOUT | no (30) | portal HTTP timeout |
