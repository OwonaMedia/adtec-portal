"""Scene sources: local asset dirs / Pexels stock first, at most ONE generated (FLUX) image per reel."""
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
DEFAULT_QUERIES = ("construction site", "concrete blocks", "house building", "bricklayer", "building materials",
                   "architecture facade", "renovation", "cement mixer")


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
                pexels_fn: Callable = pexels_photo, flux_fn: Callable = flux_image) -> Tuple[List[Path], dict]:
    """Return (scene files, report). ai count is capped at min(cfg.ai_max, AI_HARD_CAP)."""
    workdir.mkdir(parents=True, exist_ok=True)
    seed = hashlib.sha256(str(job.get("id", "")).encode()).hexdigest()
    rng = random.Random(seed)
    n = cfg.scenes
    report = {"ai": 0, "stock": 0, "local": 0}
    scenes: List[Path] = []
    cap = min(cfg.ai_max, AI_HARD_CAP) if cfg.ai_images else 0
    if cap and (job.get("image_prompt") or job.get("title")):
        d = workdir / "scene_ai.jpg"
        if flux_fn(str(job.get("image_prompt") or f"Photo, {job.get('title')}, construction, no text, no people"), cfg, d):
            scenes.append(d)
            report["ai"] += 1
    kw = [str(k) for k in (job.get("keywords") or []) if k]
    queries = (kw[:3] + list(DEFAULT_QUERIES)) if kw else list(DEFAULT_QUERIES)
    rng.shuffle(queries)
    if cfg.pexels_key:
        for i, q in enumerate(queries):
            if len(scenes) >= n:
                break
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
