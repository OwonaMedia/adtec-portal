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
VIDEO_MAX_BYTES = 60_000_000  # HEAD-Groessenpruefung: groessere Renditions werden uebersprungen (NDASI PR #55)
VIDEO_MIN_S = 4.0             # Mindest-Clipdauer in Sekunden
DEFAULT_QUERIES = ("construction site", "concrete blocks", "house building", "bricklayer", "building materials",
                   "architecture facade", "renovation", "cement mixer")
# Atmosphaeren-Stufe (Firmin 19.12.2026): Ist der thematische Pool duenn, duerfen
# themenfremde, aber stimmungs passende Clips fuellen (Licht/Wetter/Landschaft/
# Textur) – lieber ein stimmiges Fremd-Video als ein leerer Slot. Diese Begriffe
# laufen erst, wenn die thematischen Queries nicht genug Szenen liefern, und
# ihre Szenen werden im Report als scene_source="atmospheric" markiert.
ATMOSPHERIC_QUERIES = ("golden hour skyline", "dramatic clouds sky", "rain over rooftops",
                       "aerial landscape morning", "sunset over town", "morning fog landscape",
                       "dust road africa landscape", "river aerial view", "storm clouds timelapse",
                       "sunlight through trees")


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


def _video_rank(f: dict) -> Tuple[int, int, float]:
    """Ranking einer Pexels-Video-Rendition (Muster NDASI ndasi-content PR #55):
    Stufe (2 wenn fps>30, sonst 0) + (1 wenn Breite<1080, sonst 0), dann (Stufe, Breite, fps) aufsteigend.
    Damit kommen <=30 fps vor 60 fps und >=1080 px vor 720 px."""
    w = int(f.get("width") or 0)
    fps = float(f.get("fps") or 0)
    tier = (2 if fps > 30.0 else 0) + (1 if w < 1080 else 0)
    return (tier, w, fps)


def ranked_video_candidates(videos: Sequence[dict]) -> List[str]:
    """Flache Kandidatenliste (Download-Links inkl. Alternativen) aus einer Pexels-Video-Antwort.
    Nur Hochformat-Renditions >=720 px Breite, nur Videos mit Dauer >= VIDEO_MIN_S."""
    links: List[str] = []
    for v in videos or []:
        dur = float(v.get("duration") or 0)
        if not v.get("id") or dur < VIDEO_MIN_S:
            print(f"pexels_video skip: video id={v.get('id')} Dauer {dur}s < {VIDEO_MIN_S}s", flush=True)
            continue
        files = [f for f in (v.get("video_files") or []) if f.get("link") and (f.get("file_type") or "").endswith("mp4")]
        port = [f for f in files if int(f.get("height") or 0) >= int(f.get("width") or 0)]
        cands = [f for f in port if int(f.get("width") or 0) >= 720]
        if not cands:
            print(f"pexels_video skip: video id={v.get('id')} keine Hochformat-Rendition >=720px", flush=True)
            continue
        cands.sort(key=_video_rank)
        links.extend(str(c["link"]) for c in cands)
    return links


def _head_size(url: str, timeout: int) -> Optional[int]:
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "tenant-reels/0.1"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            v = r.headers.get("Content-Length") if hasattr(r, "headers") else None
            return int(v) if v else None
    except Exception as e:  # noqa: BLE001
        print(f"pexels_video: HEAD fehlgeschlagen ({url[:80]}...): {type(e).__name__}: {e}", flush=True)
        return None


def pexels_video(query: str, key: str, dest: Path, rng: random.Random, timeout: int = 60) -> bool:
    """Pexels-Video-Clip nach `dest` laden (Vorbild ndasi-content PR #55: _pexels_video_hits/fetch_stock_video).
    HEAD-Groessenpruefung (>60 MB ueberspringen), Download der Kandidaten der Reihe nach.
    Jeder Skip/Fehlschlag wird laut geloggt; Rueckgabe bleibt bool (Schnittstelle zu pick_scenes)."""
    url = "https://api.pexels.com/videos/search?" + urllib.parse.urlencode(
        {"query": query, "orientation": "portrait", "per_page": 30, "size": "medium"})
    try:
        req = urllib.request.Request(url, headers={"Authorization": key, "User-Agent": "tenant-reels/0.1"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            videos = json.loads(r.read()).get("videos") or []
    except Exception as e:  # noqa: BLE001
        print(f"pexels_video: Suche fehlgeschlagen (query={query!r}): {type(e).__name__}: {e}", flush=True)
        return False
    if not videos:
        print(f"pexels_video: keine Treffer (query={query!r})", flush=True)
        return False
    candidates = ranked_video_candidates(videos)
    if not candidates:
        print(f"pexels_video: keine brauchbare Rendition (query={query!r})", flush=True)
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    for link in candidates:
        size = _head_size(link, timeout)
        if size is not None and size > VIDEO_MAX_BYTES:
            print(f"pexels_video skip: Datei zu gross ({size} > {VIDEO_MAX_BYTES} Bytes) {link[:80]}...", flush=True)
            continue
        try:
            with urllib.request.urlopen(urllib.request.Request(link, headers={"User-Agent": "tenant-reels/0.1"}), timeout=timeout) as r:
                data = r.read()
        except Exception as e:  # noqa: BLE001
            print(f"pexels_video: Download fehlgeschlagen {link[:80]}...: {type(e).__name__}: {e}", flush=True)
            continue
        if len(data) > VIDEO_MAX_BYTES:
            print(f"pexels_video skip: Download zu gross ({len(data)} > {VIDEO_MAX_BYTES} Bytes)", flush=True)
            continue
        if len(data) <= 5000:
            print(f"pexels_video skip: Download zu klein ({len(data)} Bytes)", flush=True)
            continue
        dest.write_bytes(data)
        return True
    print(f"pexels_video: alle {len(candidates)} Kandidaten fehlgeschlagen (query={query!r})", flush=True)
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
                video_fn: Callable = pexels_video) -> Tuple[List[Path], dict]:
    """Return (scene files, report). ai count is capped at min(cfg.ai_max, AI_HARD_CAP).

    Reihenfolge je Szenen-Slot: zuerst Video (pexels_video, wenn cfg.pexels_key gesetzt),
    dann Foto-Fallback (pexels_photo), dann – bei duennem Themen-Pool – die
    Atmosphaeren-Stufe (ATMOSPHERIC_QUERIES, Video vor Foto), dann lokale Assets,
    dann Reuse-Auffuellung.
    report["kinds"] haelt je Szene "video"/"photo" in Szenen-Reihenfolge (auch nach Reuse),
    report["video"] die Anzahl der Video-Szenen, report["scene_source"] je Szene
    "thematic"/"atmospheric"/"local"/"ai" (Firmin 19.12.2026: atmosphaerisch
    gefuellte Szenen muessen erkennbar sein)."""
    workdir.mkdir(parents=True, exist_ok=True)
    seed = hashlib.sha256(str(job.get("id", "")).encode()).hexdigest()
    rng = random.Random(seed)
    n = cfg.scenes
    report = {"ai": 0, "stock": 0, "local": 0, "video": 0, "atmospheric": 0, "kinds": [], "scene_source": []}
    scenes: List[Path] = []
    kinds: List[str] = []
    sources: List[str] = []

    def _add(path: Path, kind: str, source: str = "thematic") -> None:
        scenes.append(path)
        kinds.append(kind)
        sources.append(source)
        if kind == "video":
            report["video"] += 1

    cap = min(cfg.ai_max, AI_HARD_CAP) if cfg.ai_images else 0
    if cap and (job.get("image_prompt") or job.get("title")):
        d = workdir / "scene_ai.jpg"
        if flux_fn(str(job.get("image_prompt") or f"Photo, {job.get('title')}, construction, no text, no people"), cfg, d):
            _add(d, "photo", "ai")
            report["ai"] += 1
    kw = [str(k) for k in (job.get("keywords") or []) if k]
    queries = (kw[:3] + list(DEFAULT_QUERIES)) if kw else list(DEFAULT_QUERIES)
    rng.shuffle(queries)
    if cfg.pexels_key:
        for i, q in enumerate(queries):
            if len(scenes) >= n:
                break
            dv = workdir / f"scene_video_{i}.mp4"
            if video_fn(q, cfg.pexels_key, dv, rng):
                _add(dv, "video")
                continue
            print(f"pick_scenes: Video fuer query={q!r} nicht verfuegbar, Foto-Fallback", flush=True)
            d = workdir / f"scene_stock_{i}.jpg"
            if pexels_fn(q, cfg.pexels_key, d, rng):
                _add(d, "photo")
                report["stock"] += 1
        if len(scenes) < n:
            # Atmosphaeren-Stufe: themenfremde, stimmungs passende Clips,
            # bevor lokale Assets/Wiederholungen den Slot fuellen muessen.
            atmos = list(ATMOSPHERIC_QUERIES)
            rng.shuffle(atmos)
            for j, q in enumerate(atmos):
                if len(scenes) >= n:
                    break
                dv = workdir / f"scene_atmo_{j}.mp4"
                if video_fn(q, cfg.pexels_key, dv, rng):
                    _add(dv, "video", "atmospheric")
                    report["atmospheric"] += 1
                    continue
                d = workdir / f"scene_atmo_{j}.jpg"
                if pexels_fn(q, cfg.pexels_key, d, rng):
                    _add(d, "photo", "atmospheric")
                    report["atmospheric"] += 1
            if report["atmospheric"]:
                print(f"pick_scenes: Atmosphaeren-Stufe aktiv – {report['atmospheric']} Szene(n) "
                      f"stimmungsbasiert gefuellt (scene_source=atmospheric)", flush=True)
    local = list_assets(cfg.asset_dirs)
    rng.shuffle(local)
    for f in local:
        if len(scenes) >= n:
            break
        _add(f, "video" if f.suffix.lower() in EXT_VID else "photo", "local")
        report["local"] += 1
    if len({str(s) for s in scenes}) < 3:
        raise RuntimeError("fewer than 3 distinct scene sources (set PEXELS_API_KEY or fill TR_ASSET_DIRS)")
    i = 0
    while len(scenes) < n:  # reuse, never more than 2x each
        _add(scenes[i % len(scenes)], kinds[i % len(kinds)], sources[i % len(sources)])
        i += 1
    scenes, kinds, sources = scenes[:n], kinds[:n], sources[:n]
    report["kinds"] = kinds
    report["scene_source"] = sources
    report["video"] = kinds.count("video")
    return scenes, report
