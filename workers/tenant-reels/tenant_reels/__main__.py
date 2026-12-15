"""CLI: python -m tenant_reels {check|run|render-fake|longform-check|longform-render} --env-file /etc/tenant-reels/<tenant>.env"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .config import Config, load_env_file
from .worker import process_job, run_once


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="tenant_reels")
    ap.add_argument("cmd", choices=["check", "run", "render-fake", "longform-check", "longform-render"])
    ap.add_argument("--env-file", required=True)
    ap.add_argument("--job", help="job JSON (render-fake)")
    ap.add_argument("--episode", help="episode JSON (longform-*)")
    ap.add_argument("--production", action="store_true",
                    help="longform-check: treat unresolved [[markers]] as hard problems")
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
    if a.cmd in ("longform-check", "longform-render"):
        from .longform import LFConfig, estimate_seconds, find_markers, load_episode, \
            process_longform, validate_episode
        if not a.episode:
            print(json.dumps({"status": "error", "error": "--episode is required"}))
            return 1
        ep = load_episode(Path(a.episode))
        lf = LFConfig()
        if a.cmd == "longform-check":
            problems = validate_episode(ep, cfg.tenant_id, lf, for_production=a.production)
            print(json.dumps({"id": ep.id, "tenant": ep.tenant, "lang": ep.lang,
                              "chapters": len(ep.chapters),
                              "estimated_seconds": round(estimate_seconds(ep, lf), 1),
                              "markers": sorted({m for _, m in find_markers(ep)}),
                              "problems": problems,
                              "status": "ok" if not problems else "invalid"}, ensure_ascii=False, indent=2))
            return 0 if not problems else 1
        res = process_longform(ep, cfg, lf)
        print(json.dumps({k: v for k, v in res.items() if k not in ("label_proof",)}, ensure_ascii=False, indent=2))
        return 0 if res.get("status") in ("rendered", "skipped") else 1
    if a.cmd == "run":
        res = run_once(cfg)
    else:
        res = process_job(json.loads(Path(a.job).read_text()), cfg, samples_dir=Path(a.samples_dir) if a.samples_dir else None)
    print(json.dumps({k: v for k, v in res.items() if k not in ("label_proof",)}, ensure_ascii=False, indent=2))
    return 0 if res.get("status") in ("idle", "skipped", "test_rendered", "rendered", "posted") else 1


if __name__ == "__main__":
    sys.exit(main())
