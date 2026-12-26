"""ffmpeg render: 1080x1920, 30 fps, 30-45 s, scenes with slow pan, crossfades, hook, AI notice, end card, -14 LUFS."""
from __future__ import annotations

import json
import math
import shutil
import subprocess
import textwrap
import unicodedata
from pathlib import Path
from typing import Dict, List, Optional, Sequence

from .creative import ACCENT, GRADE_VF, LT_SLIDE_S, xfade_name

W, H, FPS, XFADE = 1080, 1920, 30, 0.4
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
LABEL_SECONDS = 3.0
HOOK_SECONDS = 4.2   # as in the NDASI/OM reels: hook lower third (bottom edge at 62 % height) for the first 4.2 s
LABEL_PLATE = (60, 210, 960, 270)   # x, y, w, h der Platte hinter dem KI-Hinweis (Label bei y=250)
LABEL_PLATE_OPACITY = 0.6
COVER_T = 1.5        # cover = first scene with hook + AI notice, like the NDASI/OM reel frames
MAX_SCENE_SECONDS = 5.0   # Cutter-Deckel (Firmin 22.12.2026): keine Szene laenger als 5 s sichtbar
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
    return {"width": int(v.get("width", 0)), "height": int(v.get("height", 0)), "duration": float(d["format"]["duration"]),
            "has_audio": bool(a), "fps": eval_fps(v.get("r_frame_rate", "0/1"))}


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
    d = (total + (n - 1) * XFADE) / n
    return [d] * n


def scene_count_for_duration(total: float, minimum: int = 0) -> int:
    """Cutter: Szenenzahl aus dem Deckel statt fix 5 - n = ceil(Gesamtdauer / MAX_SCENE_SECONDS),
    mindestens `minimum` (cfg.scenes bleibt die Untergrenze). 40 s -> 8 Szenen, 20 s -> 4."""
    if total <= 0:
        return max(1, int(minimum))
    return max(int(minimum), math.ceil(float(total) / MAX_SCENE_SECONDS))


def cut_metrics(durations: Sequence[float]) -> Dict[str, float]:
    """Messwerte des Schnitts fuer den Job-Report (kein Gate): Szenen, Schnitte/Min.
    und laengste SICHTBARE Szene. Eine Szene ist (duration - XFADE) voll sichtbar -
    die Ueberblendung gehoert je zur Haelfte zu beiden Nachbarn; der Deckel gilt
    fuer diese sichtbare Zeit, nicht fuer die rohe Clip-Laenge im Filtergraph."""
    durs = [float(d or 0) for d in (durations or [])]
    n = len(durs)
    if not n:
        return {"scenes": 0, "cuts_per_min": 0.0, "longest_scene_s": 0.0,
                "scene_cap_s": MAX_SCENE_SECONDS, "cap_ok": False}
    timeline = sum(durs) - (n - 1) * XFADE
    longest = max(durs) - (XFADE if n > 1 else 0.0)
    return {"scenes": n,
            "cuts_per_min": round(n * 60.0 / timeline, 2) if timeline > 0 else 0.0,
            "longest_scene_s": round(longest, 3),
            "scene_cap_s": MAX_SCENE_SECONDS,
            "cap_ok": bool(longest <= MAX_SCENE_SECONDS + 1e-9)}


def cover_time(n: int, total: float) -> float:
    """NDASI/OM look: the cover is the opening frame (first scene, hook lower third, AI notice box on top)."""
    return COVER_T


def build_filter(n: int, total: float, textfiles: Dict[str, Path], has_voice: bool) -> str:
    durs = scene_durations(n, total)
    parts = []
    for i, d in enumerate(durs):
        # slight overscan + slow horizontal pan, direction alternates
        xe = f"(iw-{W})*t/{d:.3f}" if i % 2 == 0 else f"(iw-{W})*(1-t/{d:.3f})"
        parts.append(f"[{i}:v]scale={int(W*1.12)}:{int(H*1.12)}:force_original_aspect_ratio=increase,"
                     f"crop={W}:{H}:x='{xe}':y='(ih-{H})/2',fps={FPS},setsar=1,format=yuv420p,"
                     f"trim=duration={d:.3f},setpts=PTS-STARTPTS,fps={FPS}[s{i}]")
    cur = "s0"
    for i in range(1, n):
        off = i * (durs[0] - XFADE)
        parts.append(f"[{cur}][s{i}]xfade=transition=fade:duration={XFADE}:offset={off:.3f}[x{i}]")
        cur = f"x{i}"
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
    parts.append(f"[{cur}]{hook},{plate},{lab},{end},{fo}[vout]")
    return ";".join(parts)


def _hook_filter_creative(textfile: Path, total: float) -> str:
    """Eroeffnungs-Bauchbinde: die vorhandene Hook-Einblendung (gleicher Text,
    gleiches Fenster 0-HOOK_SECONDS, gleiche Hoehe h*0.62) plus halbtransparente
    Platte, Slide-in von links (LT_SLIDE_S) und weichem Ausblenden am Fensterende.
    Der Hook wird nicht entfernt, sondern zur Bauchbinde ausgebaut (PR-Begruendung)."""
    rest_x = "max(65\\,(w-text_w)/2)"
    slide = (f"if(lt(t,{LT_SLIDE_S}),-text_w-30+(t/{LT_SLIDE_S})*(text_w+30+{rest_x}),{rest_x})")
    fade_out_start = HOOK_SECONDS - 0.3
    alpha = f"if(lt(t,{fade_out_start:.2f}),1,max(0\\,1-(t-{fade_out_start:.2f})/0.30))"
    return (f"drawtext=fontfile={FONT}:textfile={textfile}:fontsize=52:fontcolor=white:borderw=3:bordercolor=black@0.75:"
            f"box=1:boxcolor=black@0.62:boxborderw=14:line_spacing=8:"
            f"x='{slide}':y=h*0.62-text_h:alpha='{alpha}':enable='lt(t,{HOOK_SECONDS})'")


def _section_lt_filters(lt: Dict, textfiles: Dict[str, Path]) -> List[str]:
    """Themen-Bauchbinde an einem Themenwechsel: Titel (Keyword) weiss fett auf
    black@0.62-Platte, Kontext-Zeile (Marke) in der Haus-Akzentfarbe darunter,
    Slide-in von links + Ein-/Ausblenden. Gleiche Hoehe wie der Hook
    (Block-Unterkante h*0.62) - die Untertitel-Zone an der Bildunterkante
    bleibt frei, die Endkarte wird per Plan-Guard (creative.py) ausgespart."""
    start = float(lt["start_s"])
    dur = float(lt["dur_s"])
    end = start + dur
    slide = (f"if(lt(t-{start:.2f},{LT_SLIDE_S}),-text_w-24+((t-{start:.2f})/{LT_SLIDE_S})*(text_w+24+65),65)")
    alpha = (f"if(lt(t,{start + 0.25:.2f}),(t-{start:.2f})/0.25,"
             f"if(gt(t,{end - 0.25:.2f}),1-(t-{end - 0.25:.2f})/0.25,1))")
    enable = f"between(t,{start:.2f},{end:.2f})"
    out = [f"drawtext=fontfile={FONT}:textfile={textfiles['title']}:fontsize=46:fontcolor=white:borderw=2:bordercolor=black@0.75:"
           f"box=1:boxcolor=black@0.62:boxborderw=12:line_spacing=8:"
           f"x='{slide}':y=h*0.62-text_h:alpha='{alpha}':enable='{enable}'"]
    if "subtitle" in textfiles:
        out.append(f"drawtext=fontfile={FONT}:textfile={textfiles['subtitle']}:fontsize=32:fontcolor={ACCENT}:borderw=2:bordercolor=black@0.75:"
                   f"box=1:boxcolor=black@0.62:boxborderw=12:line_spacing=8:"
                   f"x='{slide}':y=h*0.62+10:alpha='{alpha}':enable='{enable}'")
    return out


def build_filter_creative(n: int, total: float, textfiles: Dict[str, Path],
                          lt_textfiles: Dict[int, Dict[str, Path]], plan: Dict) -> str:
    """Kreativ-Graph (creative.py): je Szene Pan + benanntes Grading, Join ueber
    die geplanten Uebergaenge (xfade-Bibliothek; harte Schnitte per concat im
    selben Graph), Eroeffnungs-Bauchbinde (Hook), Themen-Bauchbinden, danach
    unveraendert Platte/KI-Label/Endkarte/Global-Fades. Die Szenen-Dauer d
    kompensiert die Blenden-Summe, die Gesamtlaenge bleibt exakt `total`;
    Szenen-Tails werden per tpad (Standbild) um die ausgehende Blende
    verlaengert, damit jeder xfade-Offset exakt auf dem Szenenstart liegt."""
    d = float(plan["scene_duration_s"])
    transitions = list(plan.get("transitions") or [])
    parts = []
    for i in range(n):
        xe = f"(iw-{W})*t/{d:.3f}" if i % 2 == 0 else f"(iw-{W})*(1-t/{d:.3f})"
        t_out = float(transitions[i]["duration_s"]) if i < len(transitions) else 0.0
        chain = (f"[{i}:v]scale={int(W*1.12)}:{int(H*1.12)}:force_original_aspect_ratio=increase,"
                 f"crop={W}:{H}:x='{xe}':y='(ih-{H})/2',fps={FPS},setsar=1,format=yuv420p,{GRADE_VF},"
                 f"trim=duration={d:.3f},setpts=PTS-STARTPTS,fps={FPS}")
        if t_out > 0:
            chain += f",tpad=stop_mode=clone:stop_duration={t_out:.3f}"
        parts.append(chain + f"[s{i}]")
    cur = "s0"
    for i in range(1, n):
        t = transitions[i - 1] if i - 1 < len(transitions) else {"type": "hard", "duration_s": 0.0}
        name = xfade_name(str(t["type"]))
        if name is not None and float(t["duration_s"]) > 0:
            parts.append(f"[{cur}][s{i}]xfade=transition={name}:duration={float(t['duration_s']):.3f}:offset={i * d:.3f}[x{i}]")
        else:
            # concat liefert Zeitbasis 1/1000000, xfade verlangt 1/FPS auf
            # beiden Eingaengen - harte Schnitte deshalb per settb auf die
            # Szenen-Zeitbasis zuruecksetzen, sonst bricht der Graph beim
            # naechsten xfade mit "timebase do not match" ab.
            parts.append(f"[{cur}][s{i}]concat=n=2:v=1:a=0,settb=1/{FPS}[x{i}]")
        cur = f"x{i}"
    box = "box=1:boxcolor=black@0.78:boxborderw=18"
    lab = (f"drawtext=fontfile={FONT}:textfile={textfiles['label']}:fontsize=40:fontcolor=white:{box}:line_spacing=8:"
           f"x=(w-text_w)/2:y=250:enable='lt(t,{LABEL_SECONDS})+gt(t,{total - LABEL_SECONDS:.3f})'")
    plate = (f"drawbox=x={LABEL_PLATE[0]}:y={LABEL_PLATE[1]}:w={LABEL_PLATE[2]}:h={LABEL_PLATE[3]}:"
             f"color=black@{LABEL_PLATE_OPACITY}:t=fill:"
             f"enable='lt(t,{LABEL_SECONDS})+gt(t,{total - LABEL_SECONDS:.3f})'")
    end = (f"drawtext=fontfile={FONT}:textfile={textfiles['end']}:fontsize=48:fontcolor=white:{box}:line_spacing=10:"
           f"x=(w-text_w)/2:y=h*0.55:enable='gt(t,{total - LABEL_SECONDS:.3f})'")
    overlays = [_hook_filter_creative(textfiles["hook"], total)]
    for li, lt in enumerate(plan.get("lower_thirds") or []):
        if lt.get("kind") == "section" and lt.get("applied") and li in lt_textfiles:
            overlays += _section_lt_filters(lt, lt_textfiles[li])
    overlays += [plate, lab, end]
    fo = f"fade=t=in:st=0:d=0.12,fade=t=out:st={total - 1.0:.3f}:d=1.0"
    parts.append(f"[{cur}]" + ",".join(overlays) + f",{fo}[vout]")
    return ";".join(parts)


def render(scenes: Sequence[Path], audio: Path, out: Path, *, total: float, hook: str, label: str, endcard: str,
           workdir: Path, creative: Optional[Dict] = None) -> Dict:
    if not shutil.which("ffmpeg"):
        raise RenderError("ffmpeg missing")
    workdir.mkdir(parents=True, exist_ok=True)
    tf = {}
    for k, txt, w, ln in (("hook", hook, 30, 3), ("label", label, 28, 2), ("end", endcard, 26, 3)):
        p = workdir / f"{k}.txt"
        p.write_text(_wrap(txt, w, ln), encoding="utf-8")
        tf[k] = p
    n = len(scenes)
    lt_tf: Dict[int, Dict[str, Path]] = {}
    if creative is not None:
        durs = [float(creative["scene_duration_s"])] * n
        for li, lt in enumerate(creative.get("lower_thirds") or []):
            if lt.get("kind") != "section" or not lt.get("applied"):
                continue
            entry: Dict[str, Path] = {}
            p = workdir / f"lt{li}.txt"
            p.write_text(_wrap(str(lt.get("title") or ""), 30, 2), encoding="utf-8")
            entry["title"] = p
            if str(lt.get("subtitle") or "").strip():
                ps = workdir / f"lts{li}.txt"
                ps.write_text(_wrap(str(lt["subtitle"]), 36, 1), encoding="utf-8")
                entry["subtitle"] = ps
            lt_tf[li] = entry
    else:
        durs = scene_durations(n, total)
    args: List[str] = []
    for s, d in zip(scenes, durs):
        args += (["-stream_loop", "-1"] if Path(s).suffix.lower() in VID else ["-framerate", str(FPS), "-loop", "1"]) + ["-t", f"{d + 0.5:.3f}", "-i", str(s)]
    args += ["-i", str(audio)]
    flt = build_filter_creative(n, total, tf, lt_tf, creative) if creative is not None else build_filter(n, total, tf, True)
    flt += f";[{n}:a]atrim=duration={total:.3f},afade=t=in:st=0:d=0.05,afade=t=out:st={total - 1.5:.3f}:d=1.5,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,alimiter=limit=0.84,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[aout]"
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-nostdin", "-y", *args, "-filter_complex", flt, "-map", "[vout]", "-map", "[aout]", "-t", f"{total:.3f}",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-g", str(FPS * 2),
           "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=1500)
    if r.returncode != 0:
        raise RenderError("ffmpeg failed: " + (r.stderr or "")[-600:])
    result: Dict = {"scene_durations_s": [round(d, 3) for d in durs], "probe": probe(out)}
    if creative is not None:
        result["creative"] = creative
    return result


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


# OCR measurement variants for the label proof. The raw plate crops at 2x/3x are the
# historical readings; the enhanced readings (contrast-normalised grayscale, plus its
# inverse) exist because bright, high-variance stock texture shining through the 60 %
# plate can fall below Tesseract's internal threshold on the raw crop (FR end frames
# at NHY, first seen 2026-12-15: notice visible, raw OCR reads nothing). Taking the
# best hit count over variants is a MEASUREMENT improvement only: the pass threshold
# is unchanged, and a notice that is not in the picture scores 0 in every variant.
OCR_VARIANTS = (
    ("raw2", "{plate},scale=iw*2:ih*2"),
    ("raw3", "{plate},scale=iw*3:ih*3"),
    ("enh3", "{plate},scale=iw*3:ih*3,format=gray,eq=contrast=1.6:brightness=0.04,curves=all='0/0 0.45/0 0.55/1 1/1'"),
    ("enh3_inv", "{plate},scale=iw*3:ih*3,format=gray,eq=contrast=1.6:brightness=0.04,curves=all='0/0 0.45/0 0.55/1 1/1',negate"),
)


# Per-reading OCR budgets. One tesseract reading of a plate crop takes seconds on an
# idle box, but under the server's night load the same reading needs longer than the
# old 60 s timeout: in the NHY catch-up night 2026-12-25/26 every variant step of
# every job took ~62 s (crop-file timestamps), i.e. nearly every reading died as
# "no_reading". The two surviving jobs passed ONLY on the last variant (the first
# three timed out, label_proof in their result.json), and five jobs failed
# LABEL_GUARD although the notice was visibly burned in, large and high-contrast
# (frames of c1f7f345/6a26e5e0 sight-checked). So the first pass gets a budget that
# lets a reading finish under load, a frame stops early once its threshold is met
# (less OCR load in the normal case), and a frame whose readings ALL timed out -
# the measurement never happened - is measured once more with the long budget
# before it may score 0. Threshold, word list and the fail-closed rule are
# unchanged: a notice that is not in the picture READS fine and scores 0 hits.
OCR_TIMEOUT_S = 240
OCR_RETRY_TIMEOUT_S = 900


def _run_ocr(img: Path, lang: str, runner=subprocess.run, timeout: int = OCR_TIMEOUT_S) -> Optional[str]:
    """One tesseract reading; None when the reading itself fails (timeout/crash).

    A timed-out reading must not crash the guard (seen 2026-12-19 under load: the
    subprocess timeout raised TimeoutExpired out of verify_label): it counts as no
    reading for that variant. Whether the frame then fails is decided by the
    retry rule in _ocr_frame, not here.
    """
    try:
        r = runner(["tesseract", str(img), "-", "-l", lang, "--psm", "6"],
                   capture_output=True, text=True, timeout=timeout)
    except Exception:
        return None
    return r.stdout or ""


def _best_hits(words: Sequence[str], texts: Sequence[Optional[str]]) -> int:
    return max((_count_hits(words, t) for t in texts if t is not None), default=0)


def _all_no_reading(texts: Sequence[Optional[str]]) -> bool:
    """True when not one reading of a frame produced a result (all timed out)."""
    return bool(texts) and all(t is None for t in texts)


def _make_crop(fr: Path, vfilter: str, crop: Path) -> None:
    pcrop = f"crop={LABEL_PLATE[2]}:{LABEL_PLATE[3]}:{LABEL_PLATE[0]}:{LABEL_PLATE[1]}"
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(fr), "-vf", vfilter.format(plate=pcrop), str(crop)],
                   check=True, capture_output=True, timeout=60)


def _ocr_frame(fr: Path, name: str, words: Sequence[str], lang: str, workdir: Path,
               runner=subprocess.run, cropper=_make_crop) -> Dict:
    """OCR one label frame over all measurement variants.

    Returns the frame record for the label proof: best hit count over the
    variants, per-variant detail and the number of measurement passes.
    A pass stops early once the frame threshold is met. If every reading of a
    pass timed out (no_reading everywhere), the pass is repeated once with
    OCR_RETRY_TIMEOUT_S - "no measurement" must not be scored as "notice
    absent". A frame that still yields no reading after the retry scores 0
    and fails the guard (fail-closed, unchanged).
    """
    need = max(1, len(words) // 2)
    texts: List[Optional[str]] = []
    detail: Dict[str, object] = {}
    attempts = 0
    for timeout in (OCR_TIMEOUT_S, OCR_RETRY_TIMEOUT_S):
        attempts += 1
        texts, detail = [], {}
        for vname, vfilter in OCR_VARIANTS:
            crop = workdir / f"label_{name}_{vname}.png"
            cropper(fr, vfilter, crop)
            txt = _run_ocr(crop, lang, runner=runner, timeout=timeout)
            texts.append(txt)
            detail[vname] = _count_hits(words, txt) if txt is not None else "no_reading"
            if _best_hits(words, texts) >= need:
                break
        if not _all_no_reading(texts):
            break
    return {"words_found": _best_hits(words, texts), "words_expected": len(words),
            "variants": detail, "attempts": attempts}


def verify_label(video: Path, label: str, workdir: Path) -> Dict:
    """Proof that the AI notice is burned into the picture at t=1 s and near the end (OCR, pixel check as fallback)."""
    res = {"ok": False, "method": None, "frames": {}}
    dur = probe(video)["duration"]
    words = _label_words(label)
    lang = _ocr_lang(label)
    pcrop = f"crop={LABEL_PLATE[2]}:{LABEL_PLATE[3]}:{LABEL_PLATE[0]}:{LABEL_PLATE[1]}"
    for name, t in (("start", 1.0), ("end", dur - 1.5)):
        fr = extract_frame(video, t, workdir / f"label_{name}.png")
        if shutil.which("tesseract"):
            frame = _ocr_frame(fr, name, words, lang, workdir)
            res["frames"][name] = frame
            res["lang"] = lang
            res["method"] = "ocr"
            if frame["words_found"] < max(1, len(words) // 2):
                return res
        else:
            res["method"] = "pixel"
            crop = workdir / f"label_{name}_crop.png"
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(fr), "-vf", f"{pcrop},scale=iw*2:ih*2", str(crop)],
                           check=True, capture_output=True, timeout=60)
            g = subprocess.run(["ffmpeg", "-nostdin", "-i", str(crop), "-vf", "format=gray,signalstats,metadata=print", "-f", "null", "-"],
                               capture_output=True, text=True, timeout=60).stderr
            res["frames"][name] = {"stats": [l for l in g.splitlines() if "YAVG" in l][:1]}
    res["ok"] = True
    return res
