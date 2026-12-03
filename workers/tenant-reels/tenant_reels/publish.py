"""Publishing through the existing OM poster scripts. HARD GUARD: never in test mode."""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Dict

from .config import Config
from .voice_policy import platform_flags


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
    else:
        env["SKIP_YOUTUBE"] = "1"
    return env


def publish(cfg: Config, video: Path, caption: str, video_url: str, title: str, captions=None) -> Dict:
    if cfg.test_mode:
        raise PublishBlocked("REELS_TEST_MODE=1: posting is disabled")
    flags = platform_flags()
    env = publish_env(cfg, video, caption, video_url, title, captions=captions)
    cwd = cfg.work_dir / "poster_state"  # the poster writes .reel_post_state.json into cwd: kept per tenant
    cwd.mkdir(parents=True, exist_ok=True)
    out: Dict = {"platform_ids": {}, **flags}
    script = Path(cfg.social_dir) / "post_reels_fb_ig.py"
    if env.get("SKIP_FB_IG") != "1" and script.is_file():
        r = subprocess.run(["python3", str(script)], cwd=str(cwd), env=env, capture_output=True, text=True, timeout=900)
        out["fb_ig_rc"] = r.returncode
        for line in (r.stdout or "").splitlines():
            if line.startswith("{") and "status" in line:
                try:
                    out["platform_ids"].update({k: v for k, v in json.loads(line).items() if k.endswith("_id")})
                except ValueError:
                    pass
    if env.get("SKIP_YOUTUBE") != "1" and (Path(cfg.social_dir) / "post_youtube.py").is_file():
        r = subprocess.run(["python3", str(Path(cfg.social_dir) / "post_youtube.py")], cwd=str(cwd), env=env,
                           capture_output=True, text=True, timeout=900)
        out["youtube_rc"] = r.returncode
    return out
