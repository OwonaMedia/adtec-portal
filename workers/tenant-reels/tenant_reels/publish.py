"""Publishing through the existing OM poster scripts. HARD GUARD: never in test mode."""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Dict

from .config import Config
from .hashtag_lookup import HashtagCache, build_providers, derive_topic_terms, enrich_caption, extract_core_tags
from .post_threads import post_threads
from .voice_policy import platform_flags

PLATFORMS = ("facebook", "instagram", "youtube", "tiktok", "threads")


def enrich_captions(cfg: Config, caption: str, captions=None, title: str = "", topic_terms=None, lang: str = "en"):
    """Run the live hashtag lookup per platform just before posting.

    Returns (captions_dict, {"platform": {"tags": [...], "source": ...,
    "reason": ...}}). The reason says why a platform stayed "static"
    (no_provider / provider_error / no_candidates / all_filtered), so a
    run record is a proof, not just an outcome. The lookup itself never
    raises (hard fallback to the original caption, source="static"), so
    posting can never fail because of it. The info dict is only logged /
    returned by publish(); the portal result schema is unchanged. Also
    used as the test-mode dry run (worker.process_job): same record,
    no posting.
    """
    caps = captions or {}
    terms = list(topic_terms) if topic_terms else derive_topic_terms(title)
    providers = build_providers(cfg, lang)
    cache = HashtagCache.in_work_dir(cfg.work_dir)
    out, info = {}, {}
    for plat in PLATFORMS:
        original = caps.get(plat) or caption
        new, sinfo = enrich_caption(original, plat, terms, extract_core_tags(original), providers, cache, None, lang=lang)
        out[plat] = new
        info[plat] = sinfo
    out["default"] = out.get("facebook") or caption
    return out, info


class PublishBlocked(RuntimeError):
    pass


def publish_env(cfg: Config, video: Path, caption: str, video_url: str, title: str, captions=None) -> Dict[str, str]:
    caps = captions or {}
    fb = caps.get("facebook") or caption
    ig = caps.get("instagram") or caption
    yt = caps.get("youtube") or caption
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG")}
    env.update({"FB_PAGE_ID": cfg.fb_page_id, "FB_PAGE_ACCESS_TOKEN": cfg.fb_token, "IG_USER_ID": cfg.ig_user_id,
                "VIDEO_FILE": str(video.resolve()), "VIDEO_URL_OVERRIDE": video_url, "SKIP_UPLOAD": "1",
                "REEL_CAPTION": fb, "IG_CAPTION": ig, "FB_DESCRIPTION": fb,
                "REEL_POST_COOLDOWN_HOURS": str(cfg.cooldown_hours), "REEL_AI_LABEL": "1",
                "FORCE": "0"})
    if not (cfg.fb_page_id and cfg.fb_token):
        env["SKIP_FB_IG"] = "1"
    if cfg.yt_token_file and Path(cfg.yt_token_file).is_file():
        env.update({"YT_TOKEN_FILE": cfg.yt_token_file, "SKIP_YOUTUBE": "0", "YT_TITLE": (title + " #shorts")[:100],
                    "YT_DESCRIPTION": yt + ("\n\n" + cfg.site_url if cfg.site_url else ""),
                    "YT_CONTAINS_SYNTHETIC_MEDIA": "1"})
        # post_youtube.py refreshes the access token itself (~1 h lifetime);
        # without the tenant's OAuth client credentials that refresh fails.
        # Pass them through only when the tenant env sets them: no defaults,
        # never logged.
        if cfg.yt_client_id:
            env["YT_CLIENT_ID"] = cfg.yt_client_id
        if cfg.yt_client_secret:
            env["YT_CLIENT_SECRET"] = cfg.yt_client_secret
    else:
        env["SKIP_YOUTUBE"] = "1"
    return env


def publish(cfg: Config, video: Path, caption: str, video_url: str, title: str, captions=None,
            topic_terms=None, lang: str = "en", skip_platforms=frozenset()) -> Dict:
    if cfg.test_mode:
        raise PublishBlocked("REELS_TEST_MODE=1: posting is disabled")
    # Publish-only-Durchlauf: Plattformen mit vorhandener externer ID werden
    # nie ein zweites Mal gepostet. Der FB/IG-Block laesst sich nur gemeinsam
    # ueberspringen (ein Poster-Skript fuer beide) – eine vorhandene ID eines
    # der beiden sperrt den Block, statt einen Doppel-Post zu riskieren.
    skip = {str(p).lower() for p in (skip_platforms or ())}
    flags = platform_flags()
    # Live hashtag lookup per platform BEFORE the poster env is built.
    # topic_terms: title words plus the job's slug/keyword tokens, when the
    # caller (worker.process_job) supplies them.
    terms = list(topic_terms) if topic_terms else derive_topic_terms(title)
    enriched, lookup_info = enrich_captions(cfg, caption, captions=captions, title=title, topic_terms=terms, lang=lang)
    env = publish_env(cfg, video, enriched.get("facebook") or caption, video_url, title, captions=enriched)
    cwd = cfg.work_dir / "poster_state"  # the poster writes .reel_post_state.json into cwd: kept per tenant
    cwd.mkdir(parents=True, exist_ok=True)
    out: Dict = {"platform_ids": {}, "hashtag_lookup": lookup_info, "skipped": sorted(skip), **flags}
    script = Path(cfg.social_dir) / "post_reels_fb_ig.py"
    if env.get("SKIP_FB_IG") != "1" and not ({"facebook", "instagram"} & skip) and script.is_file():
        r = subprocess.run(["python3", str(script)], cwd=str(cwd), env=env, capture_output=True, text=True, timeout=900)
        out["fb_ig_rc"] = r.returncode
        for line in (r.stdout or "").splitlines():
            if line.startswith("{") and "status" in line:
                try:
                    out["platform_ids"].update({k: v for k, v in json.loads(line).items() if k.endswith("_id")})
                except ValueError:
                    pass
    if "youtube" not in skip and env.get("SKIP_YOUTUBE") != "1" and (Path(cfg.social_dir) / "post_youtube.py").is_file():
        r = subprocess.run(["python3", str(Path(cfg.social_dir) / "post_youtube.py")], cwd=str(cwd), env=env,
                           capture_output=True, text=True, timeout=900)
        out["youtube_rc"] = r.returncode
    # Third channel: Threads, in-process (no poster script). post_threads
    # never raises by contract and skips cleanly when the tenant has no
    # Threads token; the try/except is belt-and-braces so a Threads failure
    # can never mask the FB/IG + YouTube results already collected above.
    if "threads" in skip:
        th = {"status": "skipped", "reason": "already_posted"}
    else:
        try:
            th = post_threads(cfg.threads_user_id, cfg.threads_token, video_url, enriched.get("threads") or caption)
        except Exception as e:  # noqa: BLE001
            th = {"status": "error", "error": f"{type(e).__name__}: {str(e)[:200]}"}
    out["threads"] = th
    if th.get("threads_id"):
        out["platform_ids"]["threads_id"] = th["threads_id"]
    return out

