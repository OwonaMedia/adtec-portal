"""Edit core ported from the Salomon Rocks V4 quality profile (13.12.2026).

Pure helpers only: sentence timing, karaoke ASS subtitles, the shared
colour grade and the edit-core gates. Nothing tenant-specific lives here -
this module is shared code for every tenant of the reel worker.

Ported from salomon-rocks `src/salomon_rocks/render.py` / `gates.py`
(build_sentence_timeline, visual_scene_durations, build_karaoke_ass,
check_probe's audio_duration_match, check_voice_dominance,
check_motion_share, check_image_no_text, check_subtitle_sync) and adapted
to this worker's dict-based gate style. The LABEL_GUARD in render.py is a
separate, older guard and is NOT touched by this module: image_no_text is
about garbled generated text in FLUX scenes, not about real brand labels.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

# --- Sentence timing (Salomon render.py, edit core 13.12.2026) ---------------

J_CUT_S = 0.25           # picture changes this long BEFORE the sentence starts
SENTENCE_PAUSE_S = 0.35  # breathing pause between spoken sentences
END_TAIL_S = 2.5         # music/CTA tail after the last spoken sentence


def build_sentence_timeline(raw_durations: Sequence[float], *,
                            pause_s: float = SENTENCE_PAUSE_S,
                            end_tail_s: float = END_TAIL_S,
                            target_duration: Optional[float] = None) -> Tuple[List[Dict], float]:
    """Turn measured per-sentence TTS durations into a spoken timeline.

    Returns (timings, reel_duration). timings[i] = {index, start, end,
    duration} in seconds on the REEL timeline. Sentences are separated by
    `pause_s` of music-only breathing room; the reel ends `end_tail_s`
    after the last sentence (CTA tail, music keeps playing - the audio
    mix always spans the full reel).

    If target_duration is larger than the natural timeline, the extra
    time is distributed as longer pauses (capped at +1.0 s per pause);
    any remainder extends the end tail. Sentence windows themselves are
    NEVER stretched - a cut can therefore never land inside a sentence.
    """
    if not raw_durations:
        raise ValueError("no sentence durations")
    durations = [max(0.1, float(d)) for d in raw_durations]
    n = len(durations)
    pauses = [pause_s] * max(0, n - 1)
    tail = end_tail_s
    natural = sum(durations) + sum(pauses) + tail
    if target_duration and target_duration > natural:
        extra = target_duration - natural
        for i in range(len(pauses)):
            add = min(1.0, extra)
            pauses[i] += add
            extra -= add
            if extra <= 0:
                break
        tail += max(0.0, extra)
    timings: List[Dict] = []
    t = 0.0
    for i, d in enumerate(durations):
        timings.append({"index": i, "start": round(t, 3),
                        "end": round(t + d, 3), "duration": round(d, 3)})
        t += d
        if i < len(pauses):
            t += pauses[i]
    total = (timings[-1]["end"] + tail) if timings else 0.0
    return timings, round(total, 3)


def visual_scene_durations(timings: Sequence[Dict], duration: float,
                           j_cut_s: float = J_CUT_S) -> List[float]:
    """One scene per sentence. Scene i starts J_CUT_S before sentence i is
    spoken (J-cut); scene 0 starts at 0. Because the pause between
    sentences (>= 0.35 s) exceeds the J-cut offset, every picture change
    lands in the pause - never inside a spoken sentence."""
    if not timings:
        raise ValueError("no timings")
    starts = [0.0]
    for t in timings[1:]:
        starts.append(max(starts[-1] + 0.1, float(t["start"]) - j_cut_s))
    durations: List[float] = []
    for i, s in enumerate(starts):
        end = starts[i + 1] if i + 1 < len(starts) else float(duration)
        durations.append(round(max(0.1, end - s), 3))
    return durations


# --- Karaoke ASS subtitles (Salomon render.py) --------------------------------

def _ass_time(seconds: float) -> str:
    seconds = max(0.0, float(seconds))
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = seconds % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def _ass_escape(text: str) -> str:
    return (text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}")
            .replace("\n", "\\N"))


# ASS stores colours as &HBBGGRR: accent 0xE8B33C -> &H003CB3E8
ACCENT = "0xE8B33C"  # the one accent colour (progress bar, karaoke sweep)
ACCENT_ASS = "&H003CB3E8"

ASS_HEADER = """[Script Info]
Title: Tenant reel karaoke subtitles
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Karaoke,DejaVu Sans,58,&H00FFFFFF,{accent},&H00000000,&H96000000,-1,0,0,0,100,100,0,0,3,10,0,2,60,60,190,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def build_karaoke_ass(sentences: Sequence[str], timings: Sequence[Dict], out: Path) -> Path:
    """Karaoke ASS: one Dialogue per sentence, timed EXACTLY to the spoken
    sentence window. Word timing inside the sentence is derived from the
    measured sentence duration, distributed proportionally to word length
    (characters + 1 space) - sentence-exact, word-approximate. {\\kf}
    sweep: words turn ACCENT as spoken. Subtitles are in the reel's own
    language because `sentences` are the spoken script sentences."""
    if len(sentences) != len(timings):
        raise ValueError("sentences/timings length mismatch")
    lines = [ASS_HEADER.format(accent=ACCENT_ASS)]
    for text, t in zip(sentences, timings):
        words = [w for w in str(text).split() if w]
        if not words:
            continue
        start, end = float(t["start"]), float(t["end"])
        span = max(0.1, end - start)
        weights = [len(w) + 1 for w in words]
        total_w = sum(weights) or 1
        parts: List[str] = []
        cursor = start
        for i, w in enumerate(words):
            if i == len(words) - 1:
                w_end = end
            else:
                w_end = start + span * (sum(weights[:i + 1]) / total_w)
            dur_cs = max(1, int(round((w_end - cursor) * 100)))
            parts.append(f"{{\\kf{dur_cs}}}{_ass_escape(w)}")
            cursor = w_end
        dialogue = " ".join(parts)
        lines.append(
            f"Dialogue: 0,{_ass_time(start)},{_ass_time(end)},Karaoke,,0,0,0,,{dialogue}")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return out


def escape_filter_path(path: Path) -> str:
    """Escape a path for use inside an ffmpeg filter argument (ass=...)."""
    return str(path).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")


# --- Colour grade: "Salomon Warm Documentary" (Salomon render.py) ------------

# One defined ffmpeg chain applied to EVERY scene so stock/FLUX/local
# material mixes into one look - controlled contrast/saturation, warm
# shadows, gentle vignette, natural skin tones.
GRADE_VF = ("eq=contrast=1.08:brightness=0.015:saturation=1.14,"
            "colorbalance=rs=0.05:gs=0.015:bs=-0.035:rh=0.04:gh=0.015:bh=-0.025,"
            "vignette=angle=PI/7")


def progress_bar_filter(total: float) -> str:
    """Full-width accent progress bar growing over the whole reel
    (per-frame x expression; w fixed because drawbox w is not per-frame)."""
    return (f"drawbox=x='-1080+t/{total:.3f}*1080':y=1906:"
            f"w=1080:h=14:color={ACCENT}@0.95:t=fill")


# --- Edit-core gates -----------------------------------------------------------
# Each gate returns {"name": ..., "ok": bool, "detail": str} like the rest
# of this worker's reports.

def gate_audio_duration_match(audio_s: float, video_s: float, tol: float = 0.3) -> Dict:
    """Audio must span the FULL video (<= 0.3 s difference). A reel whose
    music/voice ends early (silent tail) fails."""
    diff = abs(float(audio_s) - float(video_s))
    return {"name": "audio_duration_match", "ok": diff <= tol,
            "detail": f"audio {audio_s:.2f}s vs video {video_s:.2f}s (diff {diff:.2f}s, tol {tol:.1f}s)"}


def gate_motion_share(kinds: Sequence[str], durations: Sequence[float],
                      min_share: float = 0.8,
                      exempt: Optional[Sequence[bool]] = None) -> Dict:
    """Moving-image gate: stock/local VIDEO is the standard, stills are
    the exception. kinds[i] is 'video' or 'image'; exempt[i] marks
    evidence/product scenes, which are excluded from both shares. Both
    the scene-count share and the duration share of the remaining video
    scenes must be >= min_share."""
    if not kinds or len(kinds) != len(durations):
        return {"name": "motion_share", "ok": False, "detail": "no scenes or length mismatch"}
    exempt = list(exempt) if exempt is not None else [False] * len(kinds)
    idx = [i for i in range(len(kinds)) if not exempt[i]]
    if not idx:
        return {"name": "motion_share", "ok": True, "detail": "all scenes exempt (evidence/product)"}
    vid = [i for i in idx if kinds[i] == "video"]
    count_share = len(vid) / len(idx)
    total = sum(durations[i] for i in idx) or 1.0
    dur_share = sum(durations[i] for i in vid) / total
    ok = count_share >= min_share and dur_share >= min_share
    return {"name": "motion_share", "ok": ok,
            "detail": (f"video scenes {len(vid)}/{len(idx)} ({count_share:.0%}), "
                       f"video duration {dur_share:.0%} (min {min_share:.0%})")}


def voice_music_windows(timings: Sequence[Dict], duration: float) -> Tuple[List[Tuple[float, float]], List[Tuple[float, float]]]:
    """Split the reel timeline into speech windows (the sentence timings)
    and music-only windows (pauses between sentences >= 0.4 s and the
    tail after the last sentence >= 0.6 s). Used by the voice-dominance
    gate."""
    speech = [(float(t["start"]), float(t["end"])) for t in timings]
    music: List[Tuple[float, float]] = []
    for a, b in zip(speech, speech[1:]):
        lo, hi = a[1] + 0.05, b[0] - 0.05
        if hi - lo >= 0.4:
            music.append((lo, hi))
    if speech:
        lo = speech[-1][1] + 0.05
        if duration - 0.1 - lo >= 0.6:
            music.append((lo, duration - 0.1))
    return speech, music


def gate_voice_music_ratio(speech_db: Optional[float], music_db: Optional[float],
                           min_ratio_db: float = 8.0) -> Dict:
    """Voice-dominance gate from two measured window levels (dB): in
    speech windows the mix must sit at least `min_ratio_db` above the
    music-only windows."""
    if speech_db is None or music_db is None:
        return {"name": "voice_music_ratio", "ok": False, "detail": "window levels not measurable"}
    ratio = speech_db - music_db
    return {"name": "voice_music_ratio", "ok": ratio >= min_ratio_db,
            "detail": (f"speech windows {speech_db:.1f} dB vs music-only {music_db:.1f} dB "
                       f"= ratio {ratio:.1f} dB (min {min_ratio_db:.0f} dB)")}


_OCR_WORD_RE = re.compile(r"[A-Za-zÄÖÜäöüßÀ-ÿ]{4,}")


def ocr_words(text: str) -> List[str]:
    return _OCR_WORD_RE.findall(text or "")


def gate_image_no_text(ocr_text_value: str, *, generated: bool = True, scene_name: str = "") -> Dict:
    """Generated-text gate from an OCR string: AI-generated scenes must
    be TEXT-FREE (FLUX garbles text). Any readable OCR word (>= 4
    letters) in a generated scene fails; the scene must be regenerated
    or replaced. Non-generated material (stock/user photos) is not
    gated - real-world signage is legitimate there. This is NOT the
    LABEL_GUARD: that guard verifies the burned-in AI notice, this gate
    rejects garbled generated text inside a scene."""
    if not generated:
        return {"name": "image_no_text", "ok": True, "detail": "not a generated image - gate n/a"}
    words = ocr_words(ocr_text_value)
    if words:
        return {"name": "image_no_text", "ok": False,
                "detail": f"{scene_name}: OCR found text in generated scene: {' '.join(words[:6])!r}"}
    return {"name": "image_no_text", "ok": True, "detail": f"{scene_name}: no OCR text in generated scene"}


def ocr_image_text(path: Path) -> str:
    """OCR via tesseract when installed; '' when unavailable/no text.
    Never invents text."""
    exe = shutil.which("tesseract")
    if not exe:
        return ""
    try:
        proc = subprocess.run([exe, str(path), "stdout", "--psm", "6"],
                              capture_output=True, text=True, timeout=120)
        return proc.stdout.strip() if proc.returncode == 0 else ""
    except Exception:
        return ""


def check_image_no_text(path: Path, *, generated: bool = True) -> Dict:
    return gate_image_no_text(ocr_image_text(path), generated=generated, scene_name=Path(path).name)


# --- Subtitle sync gate --------------------------------------------------------

SUBTITLE_SYNC_TOLERANCE_S = 0.35


def _ass_parse_time(value: str) -> float:
    parts = value.strip().split(":")
    if len(parts) != 3:
        return 0.0
    h, m, s = parts
    return int(h) * 3600 + int(m) * 60 + float(s)


def parse_ass_events(path: Path) -> List[Dict]:
    events: List[Dict] = []
    for line in Path(path).read_text(encoding="utf-8", errors="replace").splitlines():
        if not line.startswith("Dialogue:"):
            continue
        fields = line[len("Dialogue:"):].split(",", 9)
        if len(fields) < 10:
            continue
        events.append({"start": _ass_parse_time(fields[1]), "end": _ass_parse_time(fields[2]),
                       "text": fields[9]})
    return events


def gate_subtitle_sync(events: Sequence[Dict], timings: Sequence[Dict],
                       tolerance_s: float = SUBTITLE_SYNC_TOLERANCE_S) -> Dict:
    """Every subtitle line must fall inside its spoken sentence window
    (+- tolerance). `events` and `timings` are aligned 1:1 by order; a
    count mismatch fails the gate."""
    if not events or not timings:
        return {"name": "subtitle_sync", "ok": False, "detail": "no subtitle events or timings"}
    if len(events) != len(timings):
        return {"name": "subtitle_sync", "ok": False,
                "detail": f"{len(events)} subtitle events vs {len(timings)} sentences"}
    worst = 0.0
    for i, (ev, t) in enumerate(zip(events, timings)):
        dev = max(float(t["start"]) - float(ev["start"]),
                  float(ev["end"]) - float(t["end"]), 0.0)
        worst = max(worst, dev)
        if dev > tolerance_s:
            return {"name": "subtitle_sync", "ok": False,
                    "detail": (f"line {i} deviates {dev:.2f}s from its spoken window "
                               f"(tol {tolerance_s:.2f}s)")}
    return {"name": "subtitle_sync", "ok": True,
            "detail": f"max deviation {worst:.2f}s (tol {tolerance_s:.2f}s)"}


def probe_stream_durations(path: Path) -> Dict[str, float]:
    """Per-stream durations (video vs audio) of a rendered file, for the
    audio_duration_match gate. {} when ffprobe fails."""
    r = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json",
                        "-show_streams", "-show_format", str(path)],
                       capture_output=True, text=True, timeout=60)
    if r.returncode != 0:
        return {}
    d = json.loads(r.stdout)
    fmt = float(d.get("format", {}).get("duration") or 0)
    out: Dict[str, float] = {}
    for s in d.get("streams", []):
        kind = s.get("codec_type")
        if kind in ("video", "audio"):
            out[f"{kind}_duration"] = float(s.get("duration") or fmt)
    return out
