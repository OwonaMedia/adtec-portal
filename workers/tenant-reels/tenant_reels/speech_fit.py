"""Fit the spoken script to a target share of the video length (Firmin 10.12.2026: about 50 %).

The portal stores a longer script (up to 600 chars). Before the final synthesis the worker
synthesises candidate prefixes (at sentence / clause boundaries, brand close kept at the end),
measures them and keeps the prefix whose speech duration is closest to the target share.
Video length itself is not changed.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple

DEFAULT_TAILS: Tuple[str, ...] = ()  # Marken-Schluss wird generisch erkannt (TAIL_RE), keine Mandantennamen im Code.
TAIL_RE = re.compile(r"\s*((?:More on the\s+[^.!?]{1,40}?\s+journal|La suite sur le journal\s+[^.!?]{1,40}?)\.)\s*$", re.IGNORECASE)

SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")
CLAUSE_END = re.compile(r"(?<=[,;:])\s+|(?<=\s)(?=(?:that|which|because|qui|dont)\s)")

Synth = Callable[[str, Path], Tuple[Optional[Path], str]]


def _units(text: str, clause_split_over: int = 90) -> List[Tuple[str, str]]:
    """Units as (text, separator_after). Long sentences are split at , ; : (comma kept) and before
    relative/causal connectors (that/which/because/qui/dont), so prefixes end at natural boundaries."""
    units: List[Tuple[str, str]] = []
    for sent in (x.strip() for x in SENTENCE_END.split(" ".join((text or "").split()))):
        if not sent:
            continue
        parts = [c.strip() for c in CLAUSE_END.split(sent) if c.strip()] if len(sent) > clause_split_over else [sent]
        for i, part in enumerate(parts):
            units.append((part, " " if i == len(parts) - 1 else ""))
    return units


def _end(text: str) -> str:
    t = text.rstrip(" ,;:")
    return t if re.search(r"[.!?…]$", t) else t + "."


def _join(units: List[Tuple[str, str]]) -> str:
    out = ""
    for i, (txt, sep) in enumerate(units):
        if i == len(units) - 1:
            out += _end(txt)
        else:
            out += txt + (sep if sep else " ")
    return " ".join(out.split())


DANGLING = {
    "a", "an", "the", "and", "or", "of", "to", "for", "with", "in", "on", "at", "by", "from", "as", "so", "that",
    "which", "who", "because", "between", "into", "than", "but", "if", "its", "their", "your", "our", "this", "these",
    "is", "are", "was", "were", "be", "been",
    "le", "la", "les", "un", "une", "des", "de", "du", "et", "ou", "à", "au", "aux", "en", "dans", "pour", "avec",
    "sur", "par", "qui", "que", "dont", "ce", "cette", "ces", "son", "sa", "ses", "leur", "leurs", "d", "l",
}


def ends_dangling(body: str) -> bool:
    words = re.findall(r"[\wÀ-ÿ'’-]+", body.rstrip(" .!?…,;:"))
    if not words:
        return True
    if words[-1].lower().strip("'’-") in DANGLING:
        return True
    tail = " ".join(w.lower() for w in words[-4:])
    return bool(re.search(r"\b(at|chez) (?:[\w'’-]+\s+){0,2}construction$", tail) or re.search(r"\b(is|are) \w+ing$", tail))


def split_tail(text: str, tails: Tuple[str, ...]) -> Tuple[str, str]:
    """Separate a trailing brand close (kept at the end of every candidate)."""
    t = " ".join((text or "").split())
    for tail in tails:
        tail = " ".join((tail or "").split())
        if tail and t.lower().endswith(tail.lower()):
            return t[: len(t) - len(tail)].strip(), t[len(t) - len(tail):].strip()
    m = TAIL_RE.search(t)
    if m:
        return t[: m.start(1)].strip(), m.group(1).strip()
    return t, ""


def candidates(text: str, tails: Tuple[str, ...] = ()) -> List[str]:
    body, tail = split_tail(text, tails)
    units = _units(body)
    out: List[str] = []
    for k in range(1, len(units) + 1):
        piece = _join(units[:k])
        cand = (piece + (" " + tail if tail else "")).strip()
        if cand not in out and (k == len(units) or not ends_dangling(piece)):
            out.append(cand)
    if not out and tail:
        out.append(tail)
    return out


def fit_script(text: str, synth: Synth, workdir: Path, *, video_seconds: float, target_share: float = 0.5,
               min_share: float = 0.45, max_share: float = 0.55, tails: Tuple[str, ...] = (),
               duration_of: Callable[[Path], float], max_synth: int = 4) -> Dict:
    """Synthesise the full script once, estimate the speaking rate (chars/s) from it and synthesise only the
    candidate whose estimated duration is closest to the target. At most max_synth syntheses (clone voice is slow)."""
    cands = candidates(text, tails)
    target = target_share * video_seconds
    log: List[Dict] = []
    tried: Dict[int, Dict] = {}
    synth_count = 0

    def attempt(idx: int) -> Optional[Dict]:
        nonlocal synth_count
        if idx in tried:
            return tried[idx]
        if synth_count >= max_synth:
            return None
        dest = workdir / f"voice_fit_{idx:02d}.wav"
        synth_count += 1
        wav, status = synth(cands[idx], dest)
        dur = duration_of(wav) if wav else 0.0
        rec = {"idx": idx, "text": cands[idx], "wav": wav, "status": status, "duration": dur}
        tried[idx] = rec
        log.append({"chars": len(cands[idx]), "duration": round(dur, 2), "ok": bool(wav)})
        return rec

    n = len(cands)
    if n == 0:
        return {"text": text, "wav": None, "status": "no_text", "duration": 0.0, "share": 0.0, "attempts": log}
    full = attempt(n - 1)
    if full and full["wav"] and full["duration"] <= max_share * video_seconds:
        best = full
    else:
        cps = (len(cands[n - 1]) / full["duration"]) if (full and full["wav"] and full["duration"] > 0) else 15.0
        order = sorted(range(n - 1), key=lambda i: abs(len(cands[i]) / cps - target))
        best = full if (full and full["wav"]) else None
        for idx in order:
            if synth_count >= max_synth:
                break
            rec = attempt(idx)
            if rec is None or not rec["wav"]:
                continue
            if best is None or abs(rec["duration"] - target) < abs(best["duration"] - target):
                best = rec
            if min_share * video_seconds <= rec["duration"] <= max_share * video_seconds:
                break
            # refine rate estimate with this measurement
            if rec["duration"] > 0:
                cps = len(cands[idx]) / rec["duration"]
                order = sorted([i for i in order if i not in tried], key=lambda i: abs(len(cands[i]) / cps - target))
    if best is None:
        best = {"idx": n - 1, "text": cands[-1], "wav": None, "status": full["status"] if full else "no_voice", "duration": 0.0}
    return {"text": best["text"], "wav": best["wav"], "status": best["status"], "duration": best["duration"],
            "share": best["duration"] / video_seconds if video_seconds else 0.0, "attempts": log,
            "candidates": n}


def compress_pauses(src: Path, dest: Path, *, max_pause: float = 0.3, threshold_db: float = -40.0) -> bool:
    """Shorten internal silences longer than max_pause to max_pause (clone voice inserts long pauses).
    Returns True if dest was written."""
    import subprocess
    flt = (f"silenceremove=stop_periods=-1:stop_duration={max_pause}:stop_threshold={threshold_db}dB:"
           f"stop_silence={max_pause}:detection=rms")
    r = subprocess.run(["ffmpeg", "-nostdin", "-y", "-loglevel", "error", "-i", str(src), "-af", flt, str(dest)],
                       capture_output=True, timeout=120)
    return r.returncode == 0 and dest.is_file() and dest.stat().st_size > 1000
