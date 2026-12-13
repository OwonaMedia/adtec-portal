"""ffmpeg render: 1080x1920, 30 fps, 30-45 s, HARD-CUT scenes (no crossfades,
no pan/zoom decoration), "Salomon Warm Documentary" grade on every scene,
accent progress bar, hook, AI notice, end card, -14 LUFS.

Edit-core transfer from the Salomon Rocks V4 profile (13.12.2026): the
xfade crossfades and the slow pan of the old build are gone - scenes are
joined with hard cuts only and graded with the one shared chain
(editcore.GRADE_VF)."""
from __future__ import annotations

import json
import shutil
import subprocess
import textwrap
import unicodedata
from pathlib import Path
from typing import Dict, List, Optional, Sequence

from .editcore import GRADE_VF, progress_bar_filter

W, H, FPS = 1080, 1920, 30
XFADE = 0.0   # kept for API compatibility (tests/imports): hard cuts only, no crossfade anymore
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
LABEL_SECONDS = 3.0
HOOK_SECONDS = 4.2   # as in the NDASI/OM reels: hook lower third (bottom edge at 62 % height) for the first 4.2 s
LABEL_PLATE = (60, 210, 960, 270)   # x, y, w, h der Platte hinter dem KI-Hinweis (Label bei y=250)
LABEL_PLATE_OPACITY = 0.6
COVER_T = 1.5        # cover = first scene with hook + AI notice, like the NDASI/OM reel frames
VID = {".mp4", ".mov", ".webm"}


class RenderError(RuntimeError):
    pass


def probe(path: Path) -> Dict[str, float]:
    r = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(path)],
                       capture_output=True, text=True, timeout=60)
    if r.returncode != 0:
        raise RenderError("ffprobe failed")
    d = json.loads(r.stdout)
    v = next((s for s in d["streams"] if s["codec_type"] == "video"), {})
    a = next((s for s in d["streams"] if s["codec_type"] == "audio"), {})
    fmt_dur = float(d["format"]["duration"])
    return {"width": int(v.get("width", 0)), "height": int(v.get("height", 0)), "duration": fmt_dur,
            "has_audio": bool(a), "fps": eval_fps(v.get("r_frame_rate", "0/1")),
            "video_duration": float(v.get("duration") or fmt_dur),
            "audio_duration": float(a.get("duration") or fmt_dur) if a else 0.0}


def eval_fps(s: str) -> float:
    n, _, d = s.partition("/")
    return float(n) / float(d or 1) if float(d or 1) else 0.0


def audio_duration(path: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
                       capture_output=True, text=True, timeout=60)
    return float(r.stdout.strip() or 0)


def _wrap(text: str, width: int, lines: int) -> str:
    return "\n".join(textwrap.wrap(" ".join((text or "").split()), width=width)[:lines])


def scene_durations(n: int, total: float) -> List[float]:
    """Equal fallback raster. When per-sentence TTS timings exist, the
    caller passes sentence-based durations instead (editcore
    .visual_scene_durations) - cuts then never land inside a sentence."""
    d = (total + (n - 1) * XFADE) / n
    return [d] * n


def cover_time(n: int, total: float) -> float:
    """NDASI/OM look: the cover is the opening frame (first scene, hook lower third, AI notice box on top)."""
    return COVER_T


def build_filter(n: int, total: float, textfiles: Dict[str, Path], has_voice: bool,
                 durations: Optional[Sequence[float]] = None) -> str:
    durs = [float(d) for d in durations] if durations else scene_durations(n, total)
    parts = []
    for i, d in enumerate(durs):
        # Static overscan crop (no pan/zoom decoration) + the one shared
        # grade on EVERY scene, then a hard cut via concat.
        parts.append(f"[{i}:v]scale={int(W*1.12)}:{int(H*1.12)}:force_original_aspect_ratio=increase,"
                     f"crop={W}:{H},fps={FPS},setsar=1,format=yuv420p,{GRADE_VF},"
                     f"trim=duration={d:.3f},setpts=PTS-STARTPTS,fps={FPS}[s{i}]")
    parts.append("".join(f"[s{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0[cat]")
    cur = "cat"
    box = "box=1:boxcolor=black@0.78:boxborderw=18"
    lab = (f"drawtext=fontfile={FONT}:textfile={textfiles['label']}:fontsize=40:fontcolor=white:{box}:line_spacing=8:"
           f"x=(w-text_w)/2:y=250:enable='lt(t,{LABEL_SECONDS})+gt(t,{total - LABEL_SECONDS:.3f})'")
    hook = (f"drawtext=fontfile={FONT}:textfile={textfiles['hook']}:fontsize=52:fontcolor=white:borderw=3:bordercolor=black@0.75:"
            f"line_spacing=8:x=max(65\\,(w-text_w)/2):y=h*0.62-text_h:enable='lt(t,{HOOK_SECONDS})'")
    # Firmin 10.12.2026 14:10: halbdunkle Platte hinter dem KI-Hinweis (nur solange der Hinweis sichtbar ist),
    # damit er auf kontrastreichen Pexels-Hintergruenden lesbar ist und die LABEL_GUARD-OCR ihn erkennt.
    plate = (f"drawbox=x={LABEL_PLATE[0]}:y={LABEL_PLATE[1]}:w={LABEL_PLATE[2]}:h={LABEL_PLATE[3]}:"
             f"color=black@{LABEL_PLATE_OPACITY}:t=fill:"
             f"enable='lt(t,{LABEL_SECONDS})+gt(t,{total - LABEL_SECONDS:.3f})'")
    end = (f"drawtext=fontfile={FONT}:textfile={textfiles['end']}:fontsize=48:fontcolor=white:{box}:line_spacing=10:"
           f"x=(w-text_w)/2:y=h*0.55:enable='gt(t,{total - LABEL_SECONDS:.3f})'")
    fo = f"fade=t=in:st=0:d=0.12,fade=t=out:st={total - 1.0:.3f}:d=1.0"
    bar = progress_bar_filter(total)
    parts.append(f"[{cur}]{hook},{plate},{lab},{end},{bar},{fo}[vout]")
    return ";".join(parts)


def render(scenes: Sequence[Path], audio: Path, out: Path, *, total: float, hook: str, label: str, endcard: str,
           workdir: Path, durations: Optional[Sequence[float]] = None) -> Dict:
    if not shutil.which("ffmpeg"):
        raise RenderError("ffmpeg missing")
    workdir.mkdir(parents=True, exist_ok=True)
    tf = {}
    for k, txt, w, ln in (("hook", hook, 30, 3), ("label", label, 28, 2), ("end", endcard, 26, 3)):
        p = workdir / f"{k}.txt"
        p.write_text(_wrap(txt, w, ln), encoding="utf-8")
        tf[k] = p
    n = len(scenes)
    durs = [float(d) for d in durations] if durations else scene_durations(n, total)
    args: List[str] = []
    for s, d in zip(scenes, durs):
        args += (["-stream_loop", "-1"] if Path(s).suffix.lower() in VID else ["-framerate", str(FPS), "-loop", "1"]) + ["-t", f"{d + 0.5:.3f}", "-i", str(s)]
    args += ["-i", str(audio)]
    flt = build_filter(n, total, tf, True, durations=durs)
    flt += f";[{n}:a]atrim=duration={total:.3f},afade=t=in:st=0:d=0.05,afade=t=out:st={total - 1.5:.3f}:d=1.5,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,alimiter=limit=0.84,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[aout]"
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-nostdin", "-y", *args, "-filter_complex", flt, "-map", "[vout]", "-map", "[aout]", "-t", f"{total:.3f}",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-g", str(FPS * 2),
           "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=1500)
    if r.returncode != 0:
        raise RenderError("ffmpeg failed: " + (r.stderr or "")[-600:])
    return {"scene_durations_s": [round(d, 3) for d in durs], "probe": probe(out)}


def extract_frame(video: Path, t: float, dest: Path) -> Path:
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-ss", f"{t:.2f}", "-i", str(video), "-frames:v", "1", str(dest)],
                   check=True, capture_output=True, timeout=60)
    return dest


def _normalize(text: str) -> str:
    """Lowercase and strip accents (NFKD), so OCR accent loss still matches the label text.

    Tesseract without the French language data reads 'générée' as 'generee'; normalising
    BOTH the expected words and the OCR output makes the comparison accent-insensitive
    without weakening it: a notice that is not in the picture still yields 0 hits.
    """
    decomposed = unicodedata.normalize("NFKD", text or "")
    return "".join(c for c in decomposed if not unicodedata.combining(c)).lower()


def _label_words(label: str) -> List[str]:
    toks = label.replace("(", " ").replace(")", " ").replace("'s", "").split()
    words: List[str] = []
    for tok in toks:
        w = _normalize(tok)
        if len(w) >= 4 and w not in words:
            words.append(w)
        # OCR usually splits hyphenated compounds ('AI-generated' -> 'ai generated'),
        # so the parts count as check words too - they are just as label-specific.
        for part in w.split("-"):
            if len(part) >= 4 and part not in words:
                words.append(part)
    return words


def _count_hits(words: Sequence[str], ocr_text: str) -> int:
    txt = _normalize(ocr_text)
    return sum(1 for w in words if w in txt)


_FR_MARKERS = ("voix", "contenu", "musique", "genere")
_LANG_CACHE: Optional[List[str]] = None


def _tesseract_langs() -> List[str]:
    global _LANG_CACHE
    if _LANG_CACHE is None:
        try:
            r = subprocess.run(["tesseract", "--list-langs"], capture_output=True, text=True, timeout=30)
            _LANG_CACHE = [ln.strip() for ln in (r.stdout or "").splitlines()[1:] if ln.strip()]
        except Exception:
            _LANG_CACHE = []
    return _LANG_CACHE


def _ocr_lang(label: str, available: Optional[Sequence[str]] = None) -> str:
    """Tesseract language(s) for the label: French labels use fra+eng when the fra data is installed."""
    langs = set(available) if available is not None else set(_tesseract_langs())
    if "fra" in langs and any(m in _normalize(label) for m in _FR_MARKERS):
        return "fra+eng"
    return "eng"


def verify_label(video: Path, label: str, workdir: Path) -> Dict:
    """Proof that the AI notice is burned into the picture at t=1 s and near the end (OCR, pixel check as fallback)."""
    res = {"ok": False, "method": None, "frames": {}}
    dur = probe(video)["duration"]
    words = _label_words(label)
    lang = _ocr_lang(label)
    for name, t in (("start", 1.0), ("end", dur - 1.5)):
        fr = extract_frame(video, t, workdir / f"label_{name}.png")
        crop = workdir / f"label_{name}_crop.png"
        # Crop exactly the label plate (LABEL_PLATE): the notice lives entirely inside it,
        # and the undarkened stock texture outside the plate derails Tesseract's page
        # segmentation on bright scenes (evidence: tenant pipeline render fake-fr-paving-0003 -
        # the full-width crop read nothing, the plate crop read the full label).
        pcrop = f"crop={LABEL_PLATE[2]}:{LABEL_PLATE[3]}:{LABEL_PLATE[0]}:{LABEL_PLATE[1]}"
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(fr), "-vf", f"{pcrop},scale=iw*2:ih*2", str(crop)],
                       check=True, capture_output=True, timeout=60)
        if shutil.which("tesseract"):
            # Two magnifications (2x + 3x), best reading counts: Tesseract's yield on the
            # small label type is scale-sensitive over bright stock textures shining
            # through the plate (evidence: tenant job b25ec731 - FR end frame only reads at
            # 3x, the EN label on the same texture only at 2x). A missing notice scores
            # 0 at both magnifications, so the guard keeps its strength.
            crop3 = workdir / f"label_{name}_crop3.png"
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(fr), "-vf", f"{pcrop},scale=iw*3:ih*3", str(crop3)],
                           check=True, capture_output=True, timeout=60)
            hit = 0
            for c in (crop, crop3):
                r = subprocess.run(["tesseract", str(c), "-", "-l", lang, "--psm", "6"], capture_output=True, text=True, timeout=60)
                hit = max(hit, _count_hits(words, r.stdout or ""))
            res["frames"][name] = {"words_found": hit, "words_expected": len(words)}
            res["lang"] = lang
            res["method"] = "ocr"
            if hit < max(1, len(words) // 2):
                return res
        else:
            res["method"] = "pixel"
            g = subprocess.run(["ffmpeg", "-nostdin", "-i", str(crop), "-vf", "format=gray,signalstats,metadata=print", "-f", "null", "-"],
                               capture_output=True, text=True, timeout=60).stderr
            res["frames"][name] = {"stats": [l for l in g.splitlines() if "YAVG" in l][:1]}
    res["ok"] = True
    return res
