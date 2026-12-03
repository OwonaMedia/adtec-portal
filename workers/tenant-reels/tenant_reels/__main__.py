"""CLI: python -m tenant_reels {check|run|render-fake} --env-file /etc/tenant-reels/<tenant>.env"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .config import Config, load_env_file
from .worker import process_job, run_once


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="tenant_reels")
    ap.add_argument("cmd", choices=["check", "run", "render-fake"])
    ap.add_argument("--env-file", required=True)
    ap.add_argument("--job", help="job JSON (render-fake)")
    ap.add_argument("--samples-dir")
    a = ap.parse_args(argv)
    cfg = Config.from_env(load_env_file(Path(a.env_file)))
    if a.cmd == "check":
        print(json.dumps({"tenant": cfg.tenant_id, "test_mode": cfg.test_mode,
                          "portal_configured": bool(cfg.portal_base_url and cfg.cron_secret),
                          "pexels": bool(cfg.pexels_key), "music_token": bool(cfg.music_token),
                          "social_fb_ig": bool(cfg.fb_page_id and cfg.fb_token and cfg.ig_user_id),
                          "youtube": bool(cfg.yt_token_file)}, indent=2))
        return 0
    if a.cmd == "run":
        res = run_once(cfg)
    else:
        res = process_job(json.loads(Path(a.job).read_text()), cfg, samples_dir=Path(a.samples_dir) if a.samples_dir else None)
    print(json.dumps({k: v for k, v in res.items() if k not in ("label_proof",)}, ensure_ascii=False, indent=2))
    return 0 if res.get("status") in ("idle", "skipped", "test_rendered", "rendered", "posted") else 1


if __name__ == "__main__":
    sys.exit(main())
