"""Scene sources: Pexels stock VIDEO first (moving image is the standard
since the Salomon edit-core transfer, 13.12.2026), then local asset dirs /
Pexels photos, at most ONE generated (FLUX) image per reel.

Representation rule for the Cameroon tenant brands: stock queries and the
FLUX prompt target Cameroonian people as the main subjects of person
scenes - dignified, active, no clichés."""
from __future__ import annotations

import hashlib
import json
import random
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Callable, List, Optional, Sequence, Tuple

from .config import AI_HARD_CAP, Config

EXT_IMG = {".jpg", ".jpeg", ".png", ".webp"}
EXT_VID = {".mp4", ".mov", ".webm"}
DEFAULT_QUERIES = ("african construction worker", "african bricklayer", "african engineer building site",
                   "construction site cameroon", "concrete blocks", "house building africa", "bricklayer",
                   "building materials", "architecture facade", "renovation", "cement mixer")


def list_assets(dirs: Sequence[str]) -> List[Path]:
    out: List[Path] = []
    for d in dirs:
        p = Path(d)
        if p.is_dir():
            out += sorted(f for f in p.iterdir() if f.is_file() and f.suffix.lower() in EXT_IMG | EXT_VID)
    return out


def pexels_photo(query: str, key: str, dest: Path, rng: random.Random, timeout: int = 30) -> bool:
    url = "https://api.pexels.com/v1/search?" + urllib.parse.urlencode(
        {"query": query, "orientation": "portrait", "per_page": 15})
    try:
        req = urllib.request.Request(url, headers={"Authorization": key, "User-Agent": "tenant-reels/0.1"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            photos = json.loads(r.read()).get("photos") or []
        if not photos:
            return False
        src = rng.choice(photos)["src"].get("portrait") or ""
        if not src.startswith("https://images.pexels.com/"):
            return False
        with urllib.request.urlopen(urllib.request.Request(src, headers={"User-Agent": "tenant-reels/0.1"}), timeout=timeout) as r:
            dest.write_bytes(r.read())
        return dest.stat().st_size > 5000
    except Exception:
        return False


def pexels_video(query: str, key: str, dest: Path, rng: random.Random, timeout: int = 60) -> bool:
    """One portrait stock VIDEO from the Pexels Videos API (moving image
    first). Picks a portrait file variant of a random hit; False on any
    problem so the caller falls back to photos."""
    url = "https://api.pexels.com/videos/search?" + urllib.parse.urlencode(
        {"query": query, "orientation": "portrait", "per_page": 15})
    try:
        req = urllib.request.Request(url, headers={"Authorization": key, "User-Agent": "tenant-reels/0.3"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            videos = json.loads(r.read()).get("videos") or []
        if not videos:
            return False
        rng.shuffle(videos)
        for v in videos:
            files = [f for f in (v.get("video_files") or [])
                     if f.get("link", "").startswith("https://videos.pexels.com/") and f.get("height", 0) >= f.get("width", 0)]
            if not files:
                continue
            files.sort(key=lambda f: abs((f.get("height") or 0) - 1920))
            src = files[0]["link"]
            with urllib.request.urlopen(urllib.request.Request(src, headers={"User-Agent": "tenant-reels/0.3"}), timeout=timeout) as r:
                dest.write_bytes(r.read())
            return dest.stat().st_size > 20000
        return False
    except Exception:
        return False


def flux_image(prompt: str, cfg: Config, dest: Path) -> bool:
    """Cloudflare Workers AI FLUX-1-schnell. Costs tokens: only called when TR_AI_IMAGES=1."""
    if not (cfg.cf_account_id and cfg.cf_api_token):
        return False
    import base64
    url = f"https://api.cloudflare.com/client/v4/accounts/{cfg.cf_account_id}/ai/run/@cf/black-forest-labs/flux-1-schnell"
    try:
        req = urllib.request.Request(url, data=json.dumps({"prompt": prompt, "steps": 6}).encode(), method="POST",
                                     headers={"Authorization": f"Bearer {cfg.cf_api_token}", "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=120) as r:
            b64 = (json.loads(r.read()).get("result") or {}).get("image")
        if not b64:
            return False
        dest.write_bytes(base64.b64decode(b64))
        return dest.stat().st_size > 5000
    except Exception:
        return False


def pick_scenes(job: dict, cfg: Config, workdir: Path, *,
                pexels_fn: Callable = pexels_photo, flux_fn: Callable = flux_image,
                pexels_video_fn: Callable = pexels_video) -> Tuple[List[Path], dict]:
    """Return (scene files, report). ai count is capped at min(cfg.ai_max, AI_HARD_CAP).
    Stock VIDEO is tried before stock photos for every query (motion first);
    the report counts video scenes separately so the motion_share gate can
    be computed by the caller."""
    workdir.mkdir(parents=True, exist_ok=True)
    seed = hashlib.sha256(str(job.get("id", "")).encode()).hexdigest()
    rng = random.Random(seed)
    n = cfg.scenes
    report = {"ai": 0, "stock": 0, "local": 0, "video": 0}
    scenes: List[Path] = []
    cap = min(cfg.ai_max, AI_HARD_CAP) if cfg.ai_images else 0
    if cap and (job.get("image_prompt") or job.get("title")):
        d = workdir / "scene_ai.jpg"
        if flux_fn(str(job.get("image_prompt") or
                       f"Photo, {job.get('title')}, construction in Cameroon, Cameroonian workers as the main "
                       "subjects, dignified and active at work, no text"), cfg, d):
            scenes.append(d)
            report["ai"] += 1
    kw = [str(k) for k in (job.get("keywords") or []) if k]
    queries = (kw[:3] + list(DEFAULT_QUERIES)) if kw else list(DEFAULT_QUERIES)
    rng.shuffle(queries)
    if cfg.pexels_key:
        for i, q in enumerate(queries):
            if len(scenes) >= n:
                break
            d = workdir / f"scene_stock_{i}.mp4"
            if pexels_video_fn(q, cfg.pexels_key, d, rng):
                scenes.append(d)
                report["video"] += 1
                report["stock"] += 1
                continue
            d = workdir / f"scene_stock_{i}.jpg"
            if pexels_fn(q, cfg.pexels_key, d, rng):
                scenes.append(d)
                report["stock"] += 1
    local = list_assets(cfg.asset_dirs)
    rng.shuffle(local)
    for f in local:
        if len(scenes) >= n:
            break
        scenes.append(f)
        report["local"] += 1
    if len({str(s) for s in scenes}) < 3:
        raise RuntimeError("fewer than 3 distinct scene sources (set PEXELS_API_KEY or fill TR_ASSET_DIRS)")
    i = 0
    while len(scenes) < n:  # reuse, never more than 2x each
        scenes.append(scenes[i % len(scenes)])
        i += 1
    return scenes[:n], report
