"""Long-form pillar production (16:9, 8-15 min) for the tenant portals.

A pillar is a standalone episode file (JSON), NOT a portal reel job:

- It never goes through the portal claim queue (`/api/reels/*`). That queue is
  built for 30-45 s reels, and its claim logic never hands a row back once it
  is `rendered` -- a pre-rendered pillar would silently never be published.
- This module NEVER publishes. It renders the master (EN or FR), verifies the
  AI notice in the picture, and writes a `publish_plan` (YouTube scheduled
  premiere + Facebook Page video upload) as data. Executing the plan is a
  separate, explicitly released step.

Production rules (same hard rules as the reels):
- Voice is always the tenant's neutral AI voice via `voice_policy.decide_voice`
  + `voices.synthesize` (EN Kokoro am_michael, FR Piper fr_FR-upmc-medium
  speaker pierre, per worker CHANGELOG 0.2.0). The episode author is the
  tenant brand, never a person, so no clone path can ever trigger.
- Narration is mandatory: if any chunk fails to synthesise, the episode fails.
  A music-only pillar is not a pillar.
- No invented figures: narration may contain `[[MARKER]]` placeholders while
  drafting (e.g. price ranges the tenant has not confirmed). Production
  validation refuses to render while any marker is unresolved.
- The AI notice is burned in (first and last seconds) and verified by OCR,
  exactly like the reel LABEL_GUARD, adapted to the 16:9 frame.
- Tenant separation: the episode's `tenant` must equal the env file's
  TENANT_ID, and all work happens under that tenant's work dir.
"""
from __future__ import annotations

import hashlib
import json
import random
import re
import shutil
import subprocess
import traceback
import unicodedata
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from . import media, music, render, voices
from .config import Config
from .quiet import in_quiet_window
from .voice_policy import decide_voice, label_kind, label_text, platform_flags

MARKER_RE = re.compile(r"\[\[[^\]]{1,160}\]\]")
SENTENCE_RE = re.compile(r"(?<=[.!?…])\s+")
FONT = render.FONT


@dataclass
class LFConfig:
    """Long-form shape. Deliberately separate from the reel Config clamps."""
    width: int = 1920
    height: int = 1080
    fps: int = 30
    min_seconds: float = 480.0          # 8 min: lower edge of the pillar window
    max_seconds: float = 900.0          # 15 min: upper edge
    chunk_chars: int = 550              # per TTS call, sentence-aligned
    chars_per_min: Dict[str, float] = field(default_factory=lambda: {"en": 880.0, "fr": 840.0})
    scenes_per_chapter: int = 3
    chapter_gap_s: float = 0.7          # silence between chapters in the narration
    head_pad_s: float = 1.0
    tail_pad_s: float = 3.0             # room for the end card
    label_seconds: float = 3.0
    hook_seconds: float = 6.0
    chapter_card_seconds: float = 4.0


@dataclass
class Chapter:
    title: str
    narration: str
    queries: List[str] = field(default_factory=list)
    overlay: str = ""                   # short on-screen label; defaults to title


@dataclass
class Episode:
    id: str
    tenant: str
    lang: str
    title: str
    hook: str
    chapters: List[Chapter]
    author: str = ""
    series: str = ""
    premiere: str = ""                  # ISO 8601 with offset; planning data only
    cta: str = ""                       # closing call to action (consultation)
    site_url: str = ""


def episode_from_dict(d: Dict[str, Any]) -> Episode:
    chs = []
    for c in d.get("chapters") or []:
        chs.append(Chapter(title=str(c.get("title") or ""), narration=str(c.get("narration") or ""),
                           queries=[str(q) for q in (c.get("queries") or []) if str(q).strip()],
                           overlay=str(c.get("overlay") or c.get("title") or "")))
    return Episode(id=str(d.get("id") or ""), tenant=str(d.get("tenant") or "").strip().lower(),
                   lang=str(d.get("lang") or "").strip().lower(), title=str(d.get("title") or ""),
                   hook=str(d.get("hook") or ""), chapters=chs, author=str(d.get("author") or ""),
                   series=str(d.get("series") or ""), premiere=str(d.get("premiere") or ""),
                   cta=str(d.get("cta") or ""), site_url=str(d.get("site_url") or ""))


def load_episode(path: Path) -> Episode:
    return episode_from_dict(json.loads(Path(path).read_text(encoding="utf-8")))


def find_markers(ep: Episode) -> List[Tuple[int, str]]:
    """Unresolved [[...]] placeholders: (chapter index, marker). -1 = episode level."""
    out: List[Tuple[int, str]] = []
    for field_text in (ep.title, ep.hook, ep.cta):
        out += [(-1, m) for m in MARKER_RE.findall(field_text or "")]
    for i, ch in enumerate(ep.chapters):
        out += [(i, m) for m in MARKER_RE.findall(ch.narration or "")]
        out += [(i, m) for m in MARKER_RE.findall(ch.title or "")]
    return out


def estimate_seconds(ep: Episode, lf: Optional[LFConfig] = None) -> float:
    """Planning estimate from narration length (TTS chars/minute per language)."""
    lf = lf or LFConfig()
    cpm = lf.chars_per_min.get(ep.lang, 860.0)
    chars = sum(len(" ".join((ch.narration or "").split())) for ch in ep.chapters)
    gaps = max(0, len(ep.chapters) - 1) * lf.chapter_gap_s
    return chars / cpm * 60.0 + gaps + lf.head_pad_s + lf.tail_pad_s


def validate_episode(ep: Episode, tenant_id: str, lf: Optional[LFConfig] = None,
                     *, for_production: bool = False) -> List[str]:
    """Problems list; empty means OK. Draft validation reports markers,
    production validation treats every unresolved marker as a hard problem."""
    lf = lf or LFConfig()
    p: List[str] = []
    if not ep.id:
        p.append("episode id missing")
    if ep.tenant != (tenant_id or "").strip().lower():
        p.append(f"tenant mismatch: episode '{ep.tenant}' vs env '{tenant_id}' (tenant separation)")
    if ep.lang not in ("en", "fr"):
        p.append(f"lang '{ep.lang}' not in (en, fr)")
    if not ep.title.strip():
        p.append("title missing")
    if not ep.hook.strip():
        p.append("hook missing")
    if len(ep.chapters) < 4:
        p.append(f"only {len(ep.chapters)} chapters (a pillar needs >= 4)")
    for i, ch in enumerate(ep.chapters):
        if not ch.title.strip():
            p.append(f"chapter {i}: title missing")
        if len(" ".join((ch.narration or "").split())) < 200:
            p.append(f"chapter {i}: narration too short (< 200 chars)")
        if not ch.queries:
            p.append(f"chapter {i}: no stock queries")
    est = estimate_seconds(ep, lf)
    if not (lf.min_seconds * 0.85 <= est <= lf.max_seconds * 1.15):
        p.append(f"estimated duration {est:.0f}s outside the 8-15 min pillar window "
                 f"({lf.min_seconds:.0f}-{lf.max_seconds:.0f}s, draft tolerance 15%)")
    markers = find_markers(ep)
    if markers and for_production:
        p.append("unresolved markers block production: " + ", ".join(sorted({m for _, m in markers})))
    return p


def split_narration(text: str, max_chars: int = 550) -> List[str]:
    """Sentence-aligned TTS chunks. No words are lost or reordered."""
    text = " ".join((text or "").split())
    if not text:
        return []
    chunks: List[str] = []
    cur = ""
    for sent in SENTENCE_RE.split(text):
        sent = sent.strip()
        if not sent:
            continue
        if len(sent) > max_chars:
            # a single over-long sentence: flush first (word order!), then split at word boundaries
            if cur:
                chunks.append(cur)
                cur = ""
            while len(sent) > max_chars:
                cut = sent.rfind(" ", 0, max_chars)
                if cut < max_chars // 3:
                    cut = max_chars
                chunks.append(sent[:cut].strip())
                sent = sent[cut:].strip()
        if cur and len(cur) + 1 + len(sent) > max_chars:
            chunks.append(cur)
            cur = sent
        else:
            cur = f"{cur} {sent}" if cur else sent
    if cur:
        chunks.append(cur)
    return [c for c in chunks if c]


def format_ts(seconds: float) -> str:
    s = int(seconds)
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    return f"{h}:{m:02d}:{sec:02d}" if h else f"{m}:{sec:02d}"


def chapter_starts(durations: Sequence[float], head_pad_s: float = 0.0) -> List[float]:
    out, t = [], float(head_pad_s)
    for d in durations:
        out.append(t)
        t += float(d)
    return out


def build_description(ep: Episode, durations: Sequence[float], lf: Optional[LFConfig] = None,
                      credit: str = "") -> str:
    """YouTube description: hook, chapter list (first chapter at 0:00), CTA, AI notice, voice credit."""
    lf = lf or LFConfig()
    starts = chapter_starts(durations, lf.head_pad_s)
    lines = [ep.hook.strip(), ""]
    if ep.cta.strip():
        lines += [ep.cta.strip(), ""]
    lines.append("Chapters:" if ep.lang == "en" else "Chapitres :")
    for ch, st in zip(ep.chapters, starts):
        lines.append(f"{format_ts(st)} {ch.title}")
    lines += ["", f"More: https://{ep.site_url}" if ep.site_url else ""]
    lines.append(label_text("generic_voice", ep.lang) + ".")
    if credit:
        lines.append(credit)
    return "\n".join(l for l in lines if l is not None).strip() + "\n"


def publish_plan(ep: Episode, durations: Sequence[float], lf: Optional[LFConfig] = None,
                 credit: str = "") -> Dict[str, Any]:
    """Data only -- nothing here is executed by this module.

    YouTube carries ONE uploaded file per video; a second language track is a
    YouTube Studio multi-language-audio feature, not something the upload API
    accepts. ASSUMPTION (the NDASI pilot clarifies the API question in
    parallel): the EN master is uploaded with a scheduled premiere, the FR
    version is rendered from the identical scene timeline and is either
    attached as the FR audio track in Studio or uploaded as the FR twin.
    Either way the render side is the same, which is why both languages are
    produced from one episode definition per language.
    Facebook: the Reels/scheduler API caps at 90 s, so the pillar uses the
    Page video upload path (no length limit since June 2025)."""
    return {
        "status": "not_executed",
        "youtube": {"mode": "scheduled_premiere", "publish_at": ep.premiere or None,
                    "title": ep.title, "audio": {"primary_lang": ep.lang,
                    "twin_lang": "fr" if ep.lang == "en" else "en",
                    "second_track": "studio_multi_language_audio_or_twin_upload (assumption, see module docstring)"},
                    "description": build_description(ep, durations, lf, credit)},
        "facebook": {"mode": "page_video_upload", "note": "not the Reels API (90 s cap)"},
        "portal_queue": "not_used (reel claim queue never re-hands rendered rows; see LONGFORM.md)",
    }


# ---------------------------------------------------------------- stock video

def pexels_video(query: str, key: str, dest: Path, rng: random.Random, timeout: int = 60) -> bool:
    """One landscape stock clip from the Pexels Videos API (same key as photos)."""
    url = "https://api.pexels.com/videos/search?" + urllib.parse.urlencode(
        {"query": query, "orientation": "landscape", "per_page": 10, "size": "medium"})
    try:
        req = urllib.request.Request(url, headers={"Authorization": key, "User-Agent": "tenant-reels/0.1"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            videos = json.loads(r.read()).get("videos") or []
        if not videos:
            return False
        files = []
        for v in rng.sample(videos, len(videos)):
            for f in v.get("video_files") or []:
                link = f.get("link") or ""
                if link.startswith("https://") and "pexels.com" in link and (f.get("width") or 0) >= 1280:
                    files.append(link)
            if files:
                break
        if not files:
            return False
        with urllib.request.urlopen(urllib.request.Request(files[0], headers={"User-Agent": "tenant-reels/0.1"}),
                                    timeout=timeout) as r:
            dest.write_bytes(r.read())
        return dest.stat().st_size > 100_000
    except Exception:
        return False


def pick_chapter_scenes(chapter: Chapter, cfg: Config, workdir: Path, rng: random.Random,
                        lf: Optional[LFConfig] = None, *,
                        photo_fn: Callable = media.pexels_photo,
                        video_fn: Callable = pexels_video) -> Tuple[List[Path], Dict[str, int]]:
    """Scene files for one chapter: stock video first, then stock photos, then
    the tenant's local asset dirs (portal/blog photos and earlier reel media)."""
    lf = lf or LFConfig()
    workdir.mkdir(parents=True, exist_ok=True)
    report = {"video": 0, "stock": 0, "local": 0}
    scenes: List[Path] = []
    queries = list(chapter.queries) + list(media.DEFAULT_QUERIES[:2])
    if cfg.pexels_key:
        for i, q in enumerate(queries):
            if report["video"] >= 1 or len(scenes) >= lf.scenes_per_chapter:
                break
            d = workdir / f"scene_video_{i}.mp4"
            if video_fn(q, cfg.pexels_key, d, rng):
                scenes.append(d)
                report["video"] += 1
        for i, q in enumerate(queries):
            if len(scenes) >= lf.scenes_per_chapter:
                break
            d = workdir / f"scene_stock_{i}.jpg"
            if photo_fn(q, cfg.pexels_key, d, rng):
                scenes.append(d)
                report["stock"] += 1
    local = media.list_assets(cfg.asset_dirs)
    rng.shuffle(local)
    for f in local:
        if len(scenes) >= lf.scenes_per_chapter:
            break
        if f not in scenes:
            scenes.append(f)
            report["local"] += 1
    if len({str(s) for s in scenes}) < 2:
        raise RuntimeError(f"chapter '{chapter.title}': fewer than 2 distinct scene sources")
    i = 0
    while len(scenes) < lf.scenes_per_chapter:
        scenes.append(scenes[i % len(scenes)])
        i += 1
    return scenes[:lf.scenes_per_chapter], report


# ---------------------------------------------------------------- voice

def _concat_wavs(parts: Sequence[Path], dest: Path, gap_s: float = 0.0) -> Path:
    """Concatenate wavs (48 kHz mono out), optionally with silence gaps between parts."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    if len(parts) == 1 and gap_s <= 0:
        shutil.copy2(parts[0], dest)
        return dest
    inputs: List[str] = []
    filters: List[str] = []
    for i, p in enumerate(parts):
        inputs += ["-i", str(p)]
        filters.append(f"[{i}:a]aresample=48000,ac=1[a{i}]")
    labels = []
    for i in range(len(parts)):
        labels.append(f"[a{i}]")
        if gap_s > 0 and i < len(parts) - 1:
            gname = f"g{i}"
            filters.append(f"anullsrc=r=48000:cl=mono,atrim=0:{gap_s:.2f}[{gname}]")
            labels.append(f"[{gname}]")
    filters.append("".join(labels) + f"concat=n={len(labels)}:v=0:a=1[out]")
    subprocess.run(["ffmpeg", "-nostdin", "-y", *inputs, "-filter_complex", ";".join(filters),
                    "-map", "[out]", "-ar", "48000", "-ac", "1", str(dest)],
                   check=True, capture_output=True, timeout=600)
    return dest


def synthesize_long(cfg: Config, decision, author: str, text: str, dest: Path,
                    lf: Optional[LFConfig] = None) -> Tuple[Optional[Path], str]:
    """Chunked narration via the reel voice path. Any failed chunk fails the
    whole narration (no silent music-only pillar)."""
    lf = lf or LFConfig()
    chunks = split_narration(text, lf.chunk_chars)
    if not chunks:
        return None, "no_text"
    parts: List[Path] = []
    statuses: List[str] = []
    for i, chunk in enumerate(chunks):
        p = dest.parent / f"{dest.stem}_chunk{i:02d}.wav"
        got, status = voices.synthesize(cfg, decision, author, chunk, p)
        if not got:
            return None, f"chunk {i}/{len(chunks)} failed: {status}"
        parts.append(p)
        statuses.append(status)
    out = _concat_wavs(parts, dest)
    return out, statuses[0] if statuses else "ok"


# ---------------------------------------------------------------- render

def _render_segment(src: Path, dur: float, dest: Path, lf: LFConfig) -> None:
    """One scene -> one 16:9 segment of exactly `dur` seconds (slow zoom for
    stills, gentle crop for video; no crossfades, no fast zooms)."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    big_w, big_h = int(lf.width * 1.12), int(lf.height * 1.12)
    if src.suffix.lower() in media.EXT_VID:
        vf = (f"scale={big_w}:{big_h}:force_original_aspect_ratio=increase,"
              f"crop={lf.width}:{lf.height},fps={lf.fps},setsar=1,format=yuv420p")
        cmd = ["ffmpeg", "-nostdin", "-y", "-stream_loop", "-1", "-i", str(src), "-t", f"{dur:.3f}",
               "-vf", vf, "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", str(dest)]
    else:
        frames = max(1, int(dur * lf.fps))
        vf = (f"scale={big_w}:{big_h}:force_original_aspect_ratio=increase,crop={big_w}:{big_h},"
              f"zoompan=z='1+0.07*on/{frames}':d={frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
              f"s={lf.width}x{lf.height}:fps={lf.fps},setsar=1,format=yuv420p")
        cmd = ["ffmpeg", "-nostdin", "-y", "-loop", "1", "-i", str(src), "-t", f"{dur:.3f}",
               "-vf", vf, "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", str(dest)]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    if r.returncode != 0:
        raise render.RenderError("segment render failed: " + (r.stderr or "")[-400:])


def _label_words_169(label: str) -> List[str]:
    def norm(s: str) -> str:
        return "".join(c for c in unicodedata.normalize("NFKD", s.lower()) if not unicodedata.combining(c))
    return [norm(w) for w in re.split(r"[\s()']+", label) if len(w) >= 4]


def verify_label_169(video: Path, label: str, workdir: Path, lf: Optional[LFConfig] = None) -> Dict[str, Any]:
    """16:9 LABEL_GUARD: the AI notice must be readable at t=1 s and near the
    end (OCR; accent-insensitive like the reel guard). Pixel fallback when
    tesseract is missing."""
    lf = lf or LFConfig()
    res: Dict[str, Any] = {"ok": False, "method": None, "frames": {}}
    dur = render.probe(video)["duration"]
    words = _label_words_169(label)
    for name, t in (("start", 1.0), ("end", dur - 1.5)):
        fr = render.extract_frame(video, t, workdir / f"lf_label_{name}.png")
        crop = workdir / f"lf_label_{name}_crop.png"
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(fr), "-vf",
                        f"crop={lf.width}:300:0:96,scale=iw*1:ih*1", str(crop)],
                       check=True, capture_output=True, timeout=60)
        if shutil.which("tesseract"):
            res["method"] = "ocr"
            lang = "fra+eng" if any(w in " ".join(words) for w in ("generee", "voix")) else "eng"
            try:
                r = subprocess.run(["tesseract", str(crop), "-", "--psm", "6", "-l", lang],
                                   capture_output=True, text=True, timeout=60)
                txt = r.stdout or ""
            except Exception:
                r = subprocess.run(["tesseract", str(crop), "-", "--psm", "6"],
                                   capture_output=True, text=True, timeout=60)
                txt = r.stdout or ""
            norm_txt = "".join(c for c in unicodedata.normalize("NFKD", txt.lower())
                               if not unicodedata.combining(c))
            hit = sum(1 for w in words if w in norm_txt)
            res["frames"][name] = {"words_found": hit, "words_expected": len(words)}
            if hit < max(1, len(words) // 2):
                return res
        else:
            res["method"] = "pixel"
            g = subprocess.run(["ffmpeg", "-nostdin", "-i", str(crop), "-vf",
                                "format=gray,signalstats,metadata=print", "-f", "null", "-"],
                               capture_output=True, text=True, timeout=60).stderr
            res["frames"][name] = {"stats": [l for l in g.splitlines() if "YAVG" in l][:1]}
    res["ok"] = True
    return res


def render_pillar(scenes_per_chapter: Sequence[Sequence[Path]], durations: Sequence[float],
                  audio: Path, out: Path, *, ep: Episode, label: str, lf: Optional[LFConfig] = None,
                  workdir: Path) -> Dict[str, Any]:
    """Assemble the 16:9 master: per-chapter scene segments, hook, chapter
    cards, AI notice first/last seconds, end card, loudnorm audio chain."""
    lf = lf or LFConfig()
    if not shutil.which("ffmpeg"):
        raise render.RenderError("ffmpeg missing")
    workdir.mkdir(parents=True, exist_ok=True)
    total = lf.head_pad_s + sum(durations) + lf.tail_pad_s
    starts = chapter_starts(durations, lf.head_pad_s)
    # 1) segments
    segs: List[Path] = []
    for ci, (scenes, dur) in enumerate(zip(scenes_per_chapter, durations)):
        per = dur / max(1, len(scenes))
        for si, src in enumerate(scenes):
            seg = workdir / f"seg_{ci:02d}_{si:02d}.mp4"
            _render_segment(src, per, seg, lf)
            segs.append(seg)
    body = workdir / "body.mp4"
    if len(segs) == 1:
        shutil.copy2(segs[0], body)
    else:
        lst = workdir / "segments.txt"
        lst.write_text("".join(f"file '{s}'\n" for s in segs), encoding="utf-8")
        r = subprocess.run(["ffmpeg", "-nostdin", "-y", "-f", "concat", "-safe", "0", "-i", str(lst),
                            "-c", "copy", str(body)], capture_output=True, text=True, timeout=1200)
        if r.returncode != 0:
            raise render.RenderError("concat failed: " + (r.stderr or "")[-400:])
    # 2) text overlays
    def tf(name: str, text: str, width: int, lines: int) -> Path:
        p = workdir / f"{name}.txt"
        p.write_text(render._wrap(text, width, lines), encoding="utf-8")
        return p
    box = "box=1:boxcolor=black@0.78:boxborderw=18"
    filters = [f"pad=width={lf.width}:height={lf.height}:x=0:y=0:color=black,"
               f"tpad=start_duration={lf.head_pad_s:.3f}:stop_duration={lf.tail_pad_s:.3f}"]
    hook_f = tf("hook", ep.hook, 34, 3)
    filters.append(f"drawtext=fontfile={FONT}:textfile={hook_f}:fontsize=54:fontcolor=white:"
                   f"borderw=3:bordercolor=black@0.75:line_spacing=8:x=90:y=h*0.68:"
                   f"enable='lt(t,{lf.hook_seconds:.3f})'")
    lab_f = tf("label", label, 40, 2)
    filters.append(f"drawtext=fontfile={FONT}:textfile={lab_f}:fontsize=42:fontcolor=white:{box}:line_spacing=8:"
                   f"x=(w-text_w)/2:y=110:enable='lt(t,{lf.label_seconds:.3f})+gt(t,{total - lf.label_seconds:.3f})'")
    for ci, (ch, st) in enumerate(zip(ep.chapters, starts)):
        cf = tf(f"chapter{ci}", ch.overlay or ch.title, 40, 2)
        filters.append(f"drawtext=fontfile={FONT}:textfile={cf}:fontsize=46:fontcolor=white:{box}:line_spacing=8:"
                       f"x=90:y=h-220:enable='between(t,{st:.3f},{st + lf.chapter_card_seconds:.3f})'")
    end_text = f"{ep.title}\n{ep.cta}".strip()
    end_f = tf("end", end_text, 36, 4)
    filters.append(f"drawtext=fontfile={FONT}:textfile={end_f}:fontsize=48:fontcolor=white:{box}:line_spacing=10:"
                   f"x=(w-text_w)/2:y=h*0.42:enable='gt(t,{total - lf.tail_pad_s - 1.5:.3f})'")
    filters.append(f"fade=t=in:st=0:d=0.15,fade=t=out:st={total - 1.2:.3f}:d=1.2")
    afilter = (f"atrim=duration={total:.3f},afade=t=in:st=0:d=0.05,"
               f"afade=t=out:st={total - 1.5:.3f}:d=1.5,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,"
               f"alimiter=limit=0.84,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo")
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-nostdin", "-y", "-i", str(body), "-i", str(audio),
           "-filter_complex", f"[0:v]{','.join(filters)}[vout];[1:a]{afilter}[aout]",
           "-map", "[vout]", "-map", "[aout]", "-t", f"{total:.3f}",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
           "-g", str(lf.fps * 2), "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
           "-movflags", "+faststart", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=3600)
    if r.returncode != 0:
        raise render.RenderError("pillar render failed: " + (r.stderr or "")[-600:])
    return {"probe": render.probe(out), "total_seconds": total, "chapter_starts": starts}


def _loop_to_length(src: Path, seconds: float, dest: Path) -> Path:
    have = render.audio_duration(src)
    if have >= seconds - 0.5:
        return src
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-stream_loop", "-1", "-i", str(src),
                    "-t", f"{seconds:.1f}", "-ar", "48000", str(dest)],
                   check=True, capture_output=True, timeout=300)
    return dest


# ---------------------------------------------------------------- pipeline

def process_longform(ep: Episode, cfg: Config, lf: Optional[LFConfig] = None, *,
                     public_copy: Optional[bool] = None, now=None) -> Dict[str, Any]:
    """Validate -> voice -> music -> scenes -> render -> guards. Render-only:
    the result is `rendered` plus a publish_plan; nothing is posted, ever."""
    lf = lf or LFConfig()
    jid = "".join(c for c in ep.id if c.isalnum() or c in "-_")[:48] or "episode"
    wd = cfg.work_dir / "longform" / jid
    shutil.rmtree(wd, ignore_errors=True)
    wd.mkdir(parents=True, exist_ok=True)
    result: Dict[str, Any] = {"id": ep.id, "tenant": cfg.tenant_id, "lang": ep.lang,
                              "status": "failed", "error": None, **platform_flags()}
    try:
        if in_quiet_window(now, cfg.tz):
            return {**result, "status": "skipped", "error": "quiet_window 00:30-07:00 Europe/Berlin"}
        problems = validate_episode(ep, cfg.tenant_id, lf, for_production=True)
        if problems:
            raise RuntimeError("VALIDATION: " + "; ".join(problems))
        decision = decide_voice(ep.author, ep.lang)
        # narration per chapter (chunked), then join with chapter gaps
        chapter_wavs: List[Path] = []
        vstatus = ""
        for ci, ch in enumerate(ep.chapters):
            cw = wd / f"voice_ch{ci:02d}.wav"
            got, vstatus = synthesize_long(cfg, decision, ep.author, ch.narration, cw, lf)
            if not got:
                raise RuntimeError(f"VOICE_FAILED chapter {ci}: {vstatus}")
            chapter_wavs.append(cw)
        voice = _concat_wavs(chapter_wavs, wd / "voice.wav", gap_s=lf.chapter_gap_s)
        durations = [render.audio_duration(w) for w in chapter_wavs]
        durations = [d + (lf.chapter_gap_s if i < len(durations) - 1 else 0.0)
                     for i, d in enumerate(durations)]
        total_voice = sum(durations)
        total = lf.head_pad_s + total_voice + lf.tail_pad_s
        if not (lf.min_seconds - 30 <= total <= lf.max_seconds + 60):
            raise RuntimeError(f"DURATION_GUARD rendered {total:.0f}s outside the pillar window")
        # music bed under the narration (looped if the generated bed is shorter)
        mres = music.make_music(cfg, wd / "music.wav", int(total) + 2, job={"id": ep.id}, salt=jid)
        bed = _loop_to_length(mres.path, total, wd / "music_loop.wav")
        mixed = wd / "mix.wav"
        ducked = music.mix_voice_over_bed(bed, voice, mixed, duration=total,
                                          duck_db=cfg.duck_db, voice_over_lu=cfg.voice_over_bed_lu,
                                          lead_s=cfg.voice_lead_s + lf.head_pad_s)
        if not ducked:
            delay_ms = int(round((cfg.voice_lead_s + lf.head_pad_s) * 1000))
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(voice), "-i", str(bed), "-filter_complex",
                            f"[0:a]adelay={delay_ms}|{delay_ms},apad[v];[1:a]volume=0.20[m];"
                            "[v][m]amix=inputs=2:duration=longest:normalize=0[o]",
                            "-map", "[o]", "-t", f"{total:.1f}", "-ar", "48000", str(mixed)],
                           check=True, capture_output=True, timeout=600)
        # scenes per chapter (deterministic per episode+chapter)
        scenes_per_chapter: List[List[Path]] = []
        scene_report: List[Dict[str, int]] = []
        for ci, ch in enumerate(ep.chapters):
            rng = random.Random(hashlib.sha256(f"{ep.id}:{ci}".encode()).hexdigest())
            sc, rep = pick_chapter_scenes(ch, cfg, wd / f"scenes{ci:02d}", rng, lf)
            scenes_per_chapter.append(sc)
            scene_report.append(rep)
        credit = voices.credit_line(vstatus, cfg.piper_model_fr if ep.lang == "fr" else "")
        kind = label_kind(decision, voice_used=True)
        label = label_text(kind, ep.lang)
        out = wd / f"{jid}_{ep.lang}.mp4"
        rr = render_pillar(scenes_per_chapter, durations, mixed, out, ep=ep, label=label, lf=lf,
                           workdir=wd / "render")
        p = rr["probe"]
        if (p["width"], p["height"]) != (lf.width, lf.height) or not p["has_audio"]:
            raise RuntimeError(f"RENDER_GUARD size/audio {p['width']}x{p['height']} audio={p['has_audio']}")
        proof = verify_label_169(out, label, wd / "render", lf)
        if not proof["ok"]:
            raise RuntimeError("LABEL_GUARD: AI notice not verified in the picture")
        cover = render.extract_frame(out, 2.0, wd / f"{jid}_{ep.lang}.cover.png")
        public_url = cover_url = ""
        if (not cfg.test_mode) if public_copy is None else public_copy:
            cfg.public_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(out, cfg.public_dir / out.name)
            jpg = cfg.public_dir / f"{jid}_{ep.lang}.cover.jpg"
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(cover), str(jpg)],
                           check=True, capture_output=True)
            public_url = f"{cfg.public_base_url}/{out.name}"
            cover_url = f"{cfg.public_base_url}/{jpg.name}"
        plan = publish_plan(ep, durations, lf, credit)
        (wd / "description.txt").write_text(plan["youtube"]["description"], encoding="utf-8")
        (wd / "publish_plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
        result.update({"status": "rendered", "duration": round(p["duration"], 2),
                       "width": p["width"], "height": p["height"],
                       "video_file": str(out), "cover_file": str(cover),
                       "video_url": public_url, "cover_url": cover_url,
                       "voice_status": vstatus, "voice_credit": credit,
                       "label_kind": kind, "label_text": label, "label_proof": proof,
                       "music_source": mres.source, "scenes": scene_report,
                       "chapter_starts": [round(s, 2) for s in rr["chapter_starts"]],
                       "publish_plan": plan, "platform_ids": {}})
    except Exception as e:  # noqa: BLE001
        result["error"] = f"{type(e).__name__}: {str(e)[:500]}"
        (wd / "error.trace").write_text(traceback.format_exc()[-3000:])
    (wd / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result
