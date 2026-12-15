"""Voice synthesis. The policy decides the mode; this module only executes it and re-checks the hard rule."""
from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Optional, Tuple

from .config import Config
from .voice_policy import VoiceDecision

HERE = Path(__file__).resolve().parent


def _kokoro(cfg: Config, text: str, dest: Path, lang: str) -> Tuple[Optional[Path], str]:
    voice = cfg.kokoro_voice_fr if lang == "fr" else cfg.kokoro_voice_en
    # Der NDASI-Wrapper phonemisiert ohne --lang mit seinem Default fr-fr –
    # englischer Text wurde damit französisch ausgesprochen (Beleg: EN-Reel
    # e5ce5d31, 13.12.2026, ASR-Kauderwelsch). Den Sprach-Code deshalb immer
    # explizit passend zur Job-Sprache mitgeben.
    lang_code = "fr-fr" if lang == "fr" else "en-us"
    if not voice:
        return None, "kokoro_voice_not_cleared_for_" + lang
    if not (Path(cfg.kokoro_python).is_file() and Path(cfg.kokoro_model).is_file() and Path(cfg.kokoro_voices).is_file()):
        return None, "kokoro_missing"
    script = Path(cfg.kokoro_script)
    if not script.is_file():
        return None, "kokoro_script_missing"
    tf, raw = dest.with_suffix(".txt"), dest.with_suffix(".raw.wav")
    tf.write_text(text, encoding="utf-8")
    try:
        r = subprocess.run([cfg.kokoro_python, str(script), "--text-file", str(tf), "--out", str(raw), "--model", cfg.kokoro_model,
                            "--voices", cfg.kokoro_voices, "--voice", voice, "--lang", lang_code, "--speed", "0.95"],
                           capture_output=True, text=True, timeout=240)
        if r.returncode != 0 or not raw.is_file():
            return None, "kokoro_failed"
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(raw), "-ar", "48000", "-ac", "1", str(dest)], check=True, capture_output=True, timeout=60)
        return dest, f"ok kokoro {voice} lang={lang_code}"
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
# CC BY-SA 4.0 attribution required when this model speaks (UPMC Pierre).
UPMC_FR_CREDIT = "Voix : Piper fr_FR-upmc-medium (UPMC, CC BY-SA 4.0)"
PLATFORMS = ("facebook", "instagram", "youtube", "tiktok")


def credit_line(voice_status: str, model_path: str = "") -> str:
    # Wahrheitsregel: Der Nachweis nennt die Stimme, die wirklich gesprochen
    # hat. Der Synthese-Status trägt Engine + Modell der gelaufenen Synthese
    # ("ok kokoro am_michael", "ok piper fr_FR-upmc-medium speaker=1") und
    # schlägt deshalb jeden Modellpfad aus der Konfiguration: worker.py
    # reicht cfg.piper_model_fr immer mit durch – sprach Kokoro (EN), stand
    # der Piper-Nachweis sonst fälschlich in der englischen Caption (Beleg:
    # Test-Render 11.12.2026, voice_status "ok kokoro am_michael", Caption
    # mit UPMC-Piper-Credit). Der Pfad zählt nur noch, wenn der Status gar
    # keine Engine nennt (Alt-Aufrufer).
    status = (voice_status or "").lower().replace(chr(92), "/")
    if "kokoro" in status or "piper" in status:
        blob = status
    else:
        blob = " ".join((status, (model_path or "").lower().replace(chr(92), "/")))
    if "fr_fr-upmc" in blob:
        return UPMC_FR_CREDIT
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
    lang = "fr" if decision.lang == "fr" else "en"
    # NDASI-Stand: EN spricht Kokoro (am_michael), FR spricht Piper (pierre).
    # "auto" probiert deshalb je Sprache die NDASI-Engine zuerst; eine
    # ausdrücklich gesetzte Engine (kokoro/piper/none) bleibt wie konfiguriert.
    if cfg.generic_engine == "auto":
        engines = ("piper", "kokoro") if lang == "fr" else ("kokoro", "piper")
    else:
        engines = {"kokoro": ("kokoro",), "piper": ("piper",), "none": ()}.get(cfg.generic_engine, ())
    why = []
    for eng in engines:
        got, w = _kokoro(cfg, text, dest, lang) if eng == "kokoro" else _piper(cfg, text, dest, lang)
        if got:
            return got, w
        why.append(w)
    return None, "no_generic_engine: " + ",".join(why or ["disabled"])
