"""Voice synthesis. The policy decides the mode; this module only executes it and re-checks the hard rule."""
from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Optional, Tuple

from .config import Config
from .voice_policy import CLONE, VoiceDecision, decide_voice

HERE = Path(__file__).resolve().parent


def _clone(cfg: Config, text: str, dest: Path, author: str, lang: str) -> Tuple[Optional[Path], str]:
    """Consent-gated Salomon clone via the NDASI code (read-only import in a child process, nothing patched).
    Re-checks the hard rule itself (defence in depth)."""
    if decide_voice(author, lang).mode != CLONE:
        raise PermissionError("clone voice refused: author/lang rule not met")
    if not Path(cfg.ndasi_python).is_file() or not Path(cfg.ndasi_src).is_dir():
        return None, "clone_runtime_missing"
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG")}
    env.update({"PYTHONPATH": cfg.ndasi_src, "NDASI_VOICE_ALERT": "0", "NDASI_REEL_VOICE": "1"})
    code = ("import sys;from pathlib import Path;from ndasi_content import reels;"
            "p,why=reels.synthesize_voice(Path(sys.argv[1]).read_text(),Path(sys.argv[2]),'en');"
            "print('RESULT',bool(p),why)")
    tf = dest.with_suffix(".txt")
    tf.write_text(text, encoding="utf-8")
    try:
        r = subprocess.run([cfg.ndasi_python, "-c", code, str(tf), str(dest)], env=env, capture_output=True, text=True,
                           timeout=cfg.clone_timeout, cwd=str(dest.parent))
    except subprocess.TimeoutExpired:
        return None, "clone_timeout"
    finally:
        tf.unlink(missing_ok=True)
    line = next((l for l in (r.stdout or "").splitlines() if l.startswith("RESULT ")), "")
    ok = line.startswith("RESULT True") and dest.is_file() and dest.stat().st_size > 2000
    return (dest if ok else None), (line[7:].replace("True ", "", 1)[:200] if line else f"clone_failed rc={r.returncode}")


def _kokoro(cfg: Config, text: str, dest: Path, lang: str) -> Tuple[Optional[Path], str]:
    voice = cfg.kokoro_voice_fr if lang == "fr" else cfg.kokoro_voice_en
    if not voice:
        return None, "kokoro_voice_not_cleared_for_" + lang
    if not (Path(cfg.kokoro_python).is_file() and Path(cfg.kokoro_model).is_file() and Path(cfg.kokoro_voices).is_file()):
        return None, "kokoro_missing"
    script = Path(cfg.ndasi_src) / "ndasi_content" / "kokoro_voice.py"
    if not script.is_file():
        return None, "kokoro_script_missing"
    tf, raw = dest.with_suffix(".txt"), dest.with_suffix(".raw.wav")
    tf.write_text(text, encoding="utf-8")
    try:
        r = subprocess.run([cfg.kokoro_python, str(script), "--text-file", str(tf), "--out", str(raw), "--model", cfg.kokoro_model,
                            "--voices", cfg.kokoro_voices, "--voice", voice, "--speed", "0.95"],
                           capture_output=True, text=True, timeout=240)
        if r.returncode != 0 or not raw.is_file():
            return None, "kokoro_failed"
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(raw), "-ar", "48000", "-ac", "1", str(dest)], check=True, capture_output=True, timeout=60)
        return dest, f"ok kokoro {voice}"
    except Exception as e:  # noqa: BLE001
        return None, f"kokoro_error {type(e).__name__}"
    finally:
        tf.unlink(missing_ok=True)
        raw.unlink(missing_ok=True)


def _piper(cfg: Config, text: str, dest: Path, lang: str) -> Tuple[Optional[Path], str]:
    model = cfg.piper_model_fr if lang == "fr" else cfg.piper_model_en
    if not model or not Path(model).is_file():
        return None, "piper_model_missing"
    speaker = cfg.piper_speaker_fr if lang == "fr" else cfg.piper_speaker_en
    cmd = [cfg.piper_bin or "piper", "-m", model, "-s", str(int(speaker)), "-f", str(dest)]
    try:
        r = subprocess.run(cmd, input=text, capture_output=True, text=True, timeout=240)
        tag = Path(model).stem
        return (dest, f"ok piper {tag} speaker={int(speaker)}") if r.returncode == 0 and dest.is_file() and dest.stat().st_size > 2000 else (None, "piper_failed")
    except Exception as e:  # noqa: BLE001
        return None, f"piper_error {type(e).__name__}"


# CC BY 4.0 attribution required when this model speaks (OpenSLR 94 / MLS).
MLS_FR_CREDIT = "Voix : Piper fr_FR-mls (MLS, CC BY 4.0)"
PLATFORMS = ("facebook", "instagram", "youtube", "tiktok")


def credit_line(voice_status: str, model_path: str = "") -> str:
    blob = " ".join((voice_status or "", model_path or "")).lower().replace(chr(92), "/")
    if "fr_fr-mls" in blob:
        return MLS_FR_CREDIT
    return ""


def with_credit(text: str, credit: str) -> str:
    if not credit:
        return text or ""
    t = (text or "").rstrip()
    if credit in t:
        return t
    return f"{t}\n\n{credit}" if t else credit


def credited_captions(job: dict, credit: str) -> dict:
    """Per-platform captions plus a default, each ending with the credit when one is required."""
    src = job.get("captions") if isinstance(job.get("captions"), dict) else {}
    fallback = str(job.get("caption") or job.get("title") or "")
    out = {k: with_credit(str(src.get(k) or fallback), credit) for k in PLATFORMS}
    out["default"] = with_credit(fallback, credit)
    return out


def synthesize(cfg: Config, decision: VoiceDecision, author: str, text: str, dest: Path) -> Tuple[Optional[Path], str]:
    """(wav|None, status). None = no narration (video gets music only and the 'images and music' AI notice)."""
    text = " ".join((text or "").split())
    if not text:
        return None, "no_text"
    dest.parent.mkdir(parents=True, exist_ok=True)
    if decision.is_clone:
        return _clone(cfg, text, dest, author, decision.lang)
    lang = "fr" if decision.lang == "fr" else "en"
    engines = {"auto": ("kokoro", "piper"), "kokoro": ("kokoro",), "piper": ("piper",), "none": ()}.get(cfg.generic_engine, ())
    why = []
    for eng in engines:
        got, w = _kokoro(cfg, text, dest, lang) if eng == "kokoro" else _piper(cfg, text, dest, lang)
        if got:
            return got, w
        why.append(w)
    return None, "no_generic_engine: " + ",".join(why or ["disabled"])
