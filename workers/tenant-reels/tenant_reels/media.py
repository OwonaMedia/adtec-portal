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


def _pexels_video_candidates(videos: Sequence[dict]) -> List[dict]:
    """Je Pexels-Video ein Kandidat {provider, id, page, links[]} – Links wie bisher
    per _video_rank sortiert (Alternativen inklusive). Nur Hochformat-Renditions
    >=720 px Breite, nur Videos mit Dauer >= VIDEO_MIN_S."""
    out: List[dict] = []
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
        out.append({"provider": "pexels_video", "id": str(v["id"]), "page": v.get("url", ""),
                    "links": [str(c["link"]) for c in cands]})
    return out


def ranked_video_candidates(videos: Sequence[dict]) -> List[str]:
    """Flache Kandidatenliste (Download-Links inkl. Alternativen) aus einer Pexels-Video-Antwort."""
    links: List[str] = []
    for c in _pexels_video_candidates(videos):
        links.extend(c["links"])
    return links


# --------------------------------------------------------------- Used-Buchführung
# Anbieteruebergreifend wie bei NDASI (reel_variety): UID = "<provider>:<id>",
# unverbrauchte Clips zuerst; ist der unverbrauchte Pool leer, greift die
# Used-Rotation (am laengsten nicht benutzte zuerst). Die Datei liegt im
# mandanten-eigenen Arbeitsverzeichnis (cfg.work_dir) und bleibt ueber Laeufe
# bestehen; der Worker laeuft je Mandant seriell, daher ohne Dateisperre.
STOCK_USED_KEEP = 300
STOCK_USED_FILE = ".stock_used.json"


def load_used_ids(path: Optional[Path]) -> List[str]:
    if not path:
        return []
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        ids = data.get("ids", []) if isinstance(data, dict) else []
        return [str(x) for x in ids]
    except Exception:
        return []


def record_used_id(path: Optional[Path], uid: str) -> None:
    """UID ans Ende der Used-Liste (bei Wiederverwendung wandert der Eintrag
    ans Ende – Listenreihenfolge = Nutzungsreihenfolge). Historie bleibt,
    Kappung auf STOCK_USED_KEEP wie bei NDASI."""
    if not path:
        return
    ids = [x for x in load_used_ids(path) if x != uid]
    ids.append(uid)
    try:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Path(path).write_text(json.dumps({"version": 1, "ids": ids[-STOCK_USED_KEEP:]}, ensure_ascii=False),
                              encoding="utf-8")
    except Exception as e:  # noqa: BLE001 – Buchfuehrung darf den Lauf nie kippen
        print(f"stock_used: Schreiben fehlgeschlagen: {type(e).__name__}: {e}", flush=True)


def _download_candidate(cand: dict, dest: Path, timeout: int, tag: str) -> bool:
    """Renditions eines Kandidaten der Reihe nach laden (HEAD-Groessenpruefung
    >60 MB ueberspringen, zu kleine/grosse Downloads verwerfen)."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    for link in cand["links"]:
        size = _head_size(link, timeout)
        if size is not None and size > VIDEO_MAX_BYTES:
            print(f"{tag} skip: Datei zu gross ({size} > {VIDEO_MAX_BYTES} Bytes) {link[:80]}...", flush=True)
            continue
        try:
            with urllib.request.urlopen(urllib.request.Request(link, headers={"User-Agent": "tenant-reels/0.1"}), timeout=timeout) as r:
                data = r.read()
        except Exception as e:  # noqa: BLE001
            print(f"{tag}: Download fehlgeschlagen {link[:80]}...: {type(e).__name__}: {e}", flush=True)
            continue
        if len(data) > VIDEO_MAX_BYTES:
            print(f"{tag} skip: Download zu gross ({len(data)} > {VIDEO_MAX_BYTES} Bytes)", flush=True)
            continue
        if len(data) <= 5000:
            print(f"{tag} skip: Download zu klein ({len(data)} Bytes)", flush=True)
            continue
        dest.write_bytes(data)
        return True
    return False


def _fetch_from_candidates(cands: List[dict], dest: Path, timeout: int, tag: str,
                           used_path: Optional[Path] = None) -> Optional[dict]:
    """Kandidaten eines Anbieters abarbeiten: erst unverbrauchte, dann
    Used-Rotation (aelteste zuerst). Erfolg -> Meta {provider, id, page[, reused]}."""
    used_ids = load_used_ids(used_path)
    used = set(used_ids)
    age = {u: i for i, u in enumerate(used_ids)}

    def uid(c: dict) -> str:
        return f"{c['provider']}:{c['id']}"

    fresh = [c for c in cands if uid(c) not in used]
    stale = sorted((c for c in cands if uid(c) in used), key=lambda c: age[uid(c)])
    for cand, reused in [(c, False) for c in fresh] + [(c, True) for c in stale]:
        if _download_candidate(cand, dest, timeout, tag):
            record_used_id(used_path, uid(cand))
            meta = {"provider": cand["provider"], "id": cand["id"], "page": cand.get("page", "")}
            if reused:
                meta["reused"] = True
                print(f"{tag}: Clip id={cand['id']} wiederverwendet (unverbrauchter Pool leer)", flush=True)
            return meta
    return None


def _head_size(url: str, timeout: int) -> Optional[int]:
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "tenant-reels/0.1"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            v = r.headers.get("Content-Length") if hasattr(r, "headers") else None
            return int(v) if v else None
    except Exception as e:  # noqa: BLE001
        print(f"pexels_video: HEAD fehlgeschlagen ({url[:80]}...): {type(e).__name__}: {e}", flush=True)
        return None


def _pexels_video_meta(query: str, key: str, dest: Path, rng: random.Random, timeout: int = 60,
                       used_path: Optional[Path] = None) -> Optional[dict]:
    """Meta-Variante von pexels_video: Erfolg -> {provider, id, page[, reused]},
    sonst None. Mit used_path greifen Used-Buchfuehrung + Rotation."""
    url = "https://api.pexels.com/videos/search?" + urllib.parse.urlencode(
        {"query": query, "orientation": "portrait", "per_page": 30, "size": "medium"})
    try:
        req = urllib.request.Request(url, headers={"Authorization": key, "User-Agent": "tenant-reels/0.1"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            videos = json.loads(r.read()).get("videos") or []
    except Exception as e:  # noqa: BLE001
        print(f"pexels_video: Suche fehlgeschlagen (query={query!r}): {type(e).__name__}: {e}", flush=True)
        return None
    if not videos:
        print(f"pexels_video: keine Treffer (query={query!r})", flush=True)
        return None
    candidates = _pexels_video_candidates(videos)
    if not candidates:
        print(f"pexels_video: keine brauchbare Rendition (query={query!r})", flush=True)
        return None
    meta = _fetch_from_candidates(candidates, dest, timeout, "pexels_video", used_path)
    if meta is None:
        print(f"pexels_video: alle {len(candidates)} Kandidaten fehlgeschlagen (query={query!r})", flush=True)
    return meta


def pexels_video(query: str, key: str, dest: Path, rng: random.Random, timeout: int = 60) -> bool:
    """Pexels-Video-Clip nach `dest` laden (Vorbild ndasi-content PR #55: _pexels_video_hits/fetch_stock_video).
    HEAD-Groessenpruefung (>60 MB ueberspringen), Download der Kandidaten der Reihe nach.
    Jeder Skip/Fehlschlag wird laut geloggt; Rueckgabe bleibt bool (Schnittstelle zu pick_scenes)."""
    return _pexels_video_meta(query, key, dest, rng, timeout=timeout) is not None


def _pixabay_video_candidates(hits: Sequence[dict]) -> List[dict]:
    """Je Pixabay-Treffer ein Kandidat {provider, id, page, links[]}: nur
    Hochformat-Renditions >=720 px, Rendition-Groesse (API-Feld `size`) <=60 MB,
    Dauer >= VIDEO_MIN_S; >=1080 px zuerst, dann Breite aufsteigend (Muster NDASI)."""
    out: List[dict] = []
    for v in hits or []:
        dur = float(v.get("duration") or 0)
        if not v.get("id") or dur < VIDEO_MIN_S:
            print(f"pixabay_video skip: video id={v.get('id')} Dauer {dur}s < {VIDEO_MIN_S}s", flush=True)
            continue
        cands = []
        for name in ("large", "medium", "small", "tiny"):
            f = (v.get("videos") or {}).get(name) or {}
            url = f.get("url")
            w, h = int(f.get("width") or 0), int(f.get("height") or 0)
            size = int(f.get("size") or 0)
            if url and h >= w and w >= 720 and 0 < size <= VIDEO_MAX_BYTES:
                cands.append((w, str(url)))
        if not cands:
            print(f"pixabay_video skip: video id={v.get('id')} keine Hochformat-Rendition >=720px <=60MB", flush=True)
            continue
        cands.sort(key=lambda c: (0 if c[0] >= 1080 else 1, c[0]))
        out.append({"provider": "pixabay_video", "id": str(v["id"]), "page": v.get("pageURL", ""),
                    "links": [u for _, u in cands]})
    return out


def pixabay_video(query: str, key: str, dest: Path, rng: random.Random, timeout: int = 60,
                  used_path: Optional[Path] = None) -> Optional[dict]:
    """Pixabay-Video-Clip nach `dest` laden (zweiter Pool neben Pexels, Firmin
    19.12.2026). Erfolg -> Meta {provider, id, page[, reused]}, sonst None.
    Fail-open by design: jeder Fehler (kein Key wird gar nicht erst aufgerufen,
    Netz/API) endet als None, nie als Ausnahme in den Lauf."""
    url = "https://pixabay.com/api/videos/?" + urllib.parse.urlencode(
        {"key": key, "q": query, "video_type": "film", "per_page": 80,
         "safesearch": "true", "min_width": 720})
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "tenant-reels/0.1"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            hits = json.loads(r.read()).get("hits") or []
    except Exception as e:  # noqa: BLE001
        print(f"pixabay_video: Suche fehlgeschlagen (query={query!r}): {type(e).__name__}: {e}", flush=True)
        return None
    if not hits:
        print(f"pixabay_video: keine Treffer (query={query!r})", flush=True)
        return None
    candidates = _pixabay_video_candidates(hits)
    if not candidates:
        print(f"pixabay_video: keine brauchbare Rendition (query={query!r})", flush=True)
        return None
    meta = _fetch_from_candidates(candidates, dest, timeout, "pixabay_video", used_path)
    if meta is None:
        print(f"pixabay_video: alle {len(candidates)} Kandidaten fehlgeschlagen (query={query!r})", flush=True)
    return meta


def fetch_scene_video(query: str, cfg: Config, dest: Path, rng: random.Random,
                      used_path: Optional[Path] = None) -> Optional[dict]:
    """Eine Szene per Video fuellen: Pexels zuerst, Pixabay fuellt auf, wenn
    Pexels nichts liefert (keine Doppel-Abfragen). Ohne PIXABAY_API_KEY laeuft
    nur Pexels (fail-open). Erfolg -> Meta inkl. provider, sonst None."""
    if cfg.pexels_key:
        meta = _pexels_video_meta(query, cfg.pexels_key, dest, rng, used_path=used_path)
        if meta:
            return meta
    if cfg.pixabay_key:
        try:
            meta = pixabay_video(query, cfg.pixabay_key, dest, rng, used_path=used_path)
        except Exception as e:  # noqa: BLE001 – Pixabay darf den Lauf nie kippen
            print(f"pixabay_video: unerwarteter Fehler (query={query!r}): {type(e).__name__}: {e}", flush=True)
            meta = None
        if meta:
            print(f"pick_scenes: Szene ueber Pixabay gefuellt (query={query!r}, id={meta['id']})", flush=True)
            return meta
    return None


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

    Reihenfolge je Szenen-Slot: zuerst Video (Pexels, dann Pixabay als zweiter
    Pool – fetch_scene_video; Used-Buchfuehrung + Rotation ueber
    cfg.work_dir/.stock_used.json), dann Foto-Fallback (pexels_photo), dann –
    bei duennem Themen-Pool – die Atmosphaeren-Stufe (ATMOSPHERIC_QUERIES,
    Video vor Foto), dann lokale Assets, dann Reuse-Auffuellung.
    report["kinds"] haelt je Szene "video"/"photo" in Szenen-Reihenfolge (auch nach Reuse),
    report["video"] die Anzahl der Video-Szenen, report["scene_source"] je Szene
    "thematic"/"atmospheric"/"local"/"ai" (Firmin 19.12.2026: atmosphaerisch
    gefuellte Szenen muessen erkennbar sein), report["scene_provider"] je Szene
    der Video-Anbieter ("pexels_video"/"pixabay_video"/"") und report["pixabay"]
    die Zahl der ueber Pixabay gefuellten Szenen. report["scene_clip"] haelt je
    Szene die Clip-Identitaet ("<provider>:<id>" bei Stock-Videos, "local:<pfad>"
    bei eigenen Assets, "ai:flux" beim KI-Bild, "" wenn unbekannt) - die Regie
    (director.py) prueft damit Wiederholungen IM Reel."""
    workdir.mkdir(parents=True, exist_ok=True)
    seed = hashlib.sha256(str(job.get("id", "")).encode()).hexdigest()
    rng = random.Random(seed)
    n = cfg.scenes
    report = {"ai": 0, "stock": 0, "local": 0, "video": 0, "atmospheric": 0, "pixabay": 0,
              "kinds": [], "scene_source": [], "scene_provider": [], "scene_clip": []}
    scenes: List[Path] = []
    kinds: List[str] = []
    sources: List[str] = []
    providers: List[str] = []
    clips: List[str] = []
    used_path = Path(cfg.work_dir) / STOCK_USED_FILE
    legacy_video = video_fn is not pexels_video  # Test-Fakes: bool-Vertrag wie bisher, ohne Tracking

    def _add(path: Path, kind: str, source: str = "thematic", provider: str = "", clip: str = "") -> None:
        scenes.append(path)
        kinds.append(kind)
        sources.append(source)
        providers.append(provider)
        clips.append(clip)
        if kind == "video":
            report["video"] += 1

    cap = min(cfg.ai_max, AI_HARD_CAP) if cfg.ai_images else 0
    if cap and (job.get("image_prompt") or job.get("title")):
        d = workdir / "scene_ai.jpg"
        if flux_fn(str(job.get("image_prompt") or f"Photo, {job.get('title')}, construction, no text, no people"), cfg, d):
            _add(d, "photo", "ai", "", "ai:flux")
            report["ai"] += 1
    kw = [str(k) for k in (job.get("keywords") or []) if k]
    queries = (kw[:3] + list(DEFAULT_QUERIES)) if kw else list(DEFAULT_QUERIES)
    rng.shuffle(queries)
    if cfg.pexels_key or cfg.pixabay_key:
        def _try_video(q: str, dv: Path, source: str) -> bool:
            """Video-Stufe einer Szene: echt = fetch_scene_video (Pexels ->
            Pixabay, mit Used-Tracking); Test-Fakes = bool-Vertrag wie bisher."""
            if legacy_video:
                if video_fn(q, cfg.pexels_key, dv, rng):
                    _add(dv, "video", source, "pexels_video")
                    return True
                return False
            meta = fetch_scene_video(q, cfg, dv, rng, used_path=used_path)
            if meta:
                _add(dv, "video", source, meta["provider"], f"{meta['provider']}:{meta['id']}")
                if meta["provider"] == "pixabay_video":
                    report["pixabay"] += 1
                return True
            return False

        for i, q in enumerate(queries):
            if len(scenes) >= n:
                break
            dv = workdir / f"scene_video_{i}.mp4"
            if _try_video(q, dv, "thematic"):
                continue
            print(f"pick_scenes: Video fuer query={q!r} nicht verfuegbar, Foto-Fallback", flush=True)
            if cfg.pexels_key:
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
                if _try_video(q, dv, "atmospheric"):
                    report["atmospheric"] += 1
                    continue
                if cfg.pexels_key:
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
        _add(f, "video" if f.suffix.lower() in EXT_VID else "photo", "local", "", f"local:{f}")
        report["local"] += 1
    if len({str(s) for s in scenes}) < 3:
        raise RuntimeError("fewer than 3 distinct scene sources (set PEXELS_API_KEY or fill TR_ASSET_DIRS)")
    i = 0
    while len(scenes) < n:  # reuse, never more than 2x each
        _add(scenes[i % len(scenes)], kinds[i % len(kinds)], sources[i % len(sources)],
             providers[i % len(providers)], clips[i % len(clips)])
        i += 1
    scenes, kinds, sources, providers, clips = scenes[:n], kinds[:n], sources[:n], providers[:n], clips[:n]
    report["kinds"] = kinds
    report["scene_source"] = sources
    report["scene_provider"] = providers
    report["scene_clip"] = clips
    report["video"] = kinds.count("video")
    report["pixabay"] = providers.count("pixabay_video")
    return scenes, report


def top_up_scenes(scenes: List[Path], report: dict, target: int) -> Tuple[List[Path], dict]:
    """Szenenliste per Wiederverwendung (Rotation wie in pick_scenes) auf `target`
    verlaengern - gebraucht, wenn die echte Stimm-Dauer den Job nach dem Szenen-
    Sammeln verlaengert und der Cutter-Deckel dadurch mehr Szenen verlangt.
    kinds/scene_source/scene_provider werden synchron mitgezogen."""
    scenes = list(scenes or [])
    if not scenes or len(scenes) >= target:
        return scenes, report
    kinds = list(report.get("kinds") or [])
    sources = list(report.get("scene_source") or [])
    providers = list(report.get("scene_provider") or [])
    clips = list(report.get("scene_clip") or [])
    base = len(scenes)
    i = 0
    while len(scenes) < target:
        j = i % base
        scenes.append(scenes[j])
        if kinds:
            kinds.append(kinds[j % len(kinds)])
        if sources:
            sources.append(sources[j % len(sources)])
        if providers:
            providers.append(providers[j % len(providers)])
        if clips:
            clips.append(clips[j % len(clips)])
        i += 1
    if kinds:
        report["kinds"] = kinds
        report["video"] = kinds.count("video")
    if sources:
        report["scene_source"] = sources
    if providers:
        report["scene_provider"] = providers
        report["pixabay"] = providers.count("pixabay_video")
    if clips:
        report["scene_clip"] = clips
    return scenes, report
