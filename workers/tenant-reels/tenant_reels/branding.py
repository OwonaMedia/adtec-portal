"""Intro/outro branding for rendered reels (feature flag per tenant, default OFF).

Start: the tenant sound logo (sting) is mixed over the opening seconds with the
reel track ducked underneath, and the tenant logo bug sits in the top-left
corner for the first seconds. End: the tenant portrait outro is concatenated.
Assets live server-side in the tenant's branding directory (Config.branding_path);
this module is tenant-agnostic - the file names are fixed conventions
(bug.png, sting.wav|sting.mp3, outro-portrait.mp4), never tenant names.

Fail-closed, same philosophy as RENDER_GUARD / LABEL_GUARD: when the flag is ON
but an asset is missing or unusable, the job fails with a BRANDING_* error
instead of silently delivering an unbranded reel. The duration guards in the
worker run on the reel BEFORE branding, so appending the outro never trips
the 30-45 s reel gate.
"""
from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Dict

from . import render
from .config import Config

BUG_NAME = "bug.png"
STING_CANDIDATES = ("sting.wav", "sting.mp3")
OUTRO_NAME = "outro-portrait.mp4"
BUG_X, BUG_Y = 48, 64   # as in the intro/outro master template (top-left)


class BrandingError(RuntimeError):
    pass


def resolve_assets(cfg: Config) -> Dict:
    """Locate and validate the tenant's branding assets. Raises BrandingError."""
    d = cfg.branding_path
    bug = d / BUG_NAME
    if not bug.is_file():
        raise BrandingError(f"BRANDING_ASSET_MISSING {BUG_NAME} in {d}")
    sting = next((d / n for n in STING_CANDIDATES if (d / n).is_file()), None)
    if sting is None:
        raise BrandingError(f"BRANDING_ASSET_MISSING sting ({' or '.join(STING_CANDIDATES)}) in {d}")
    outro = d / OUTRO_NAME
    if not outro.is_file():
        raise BrandingError(f"BRANDING_ASSET_MISSING {OUTRO_NAME} in {d}")
    op = render.probe(outro)
    if (op["width"], op["height"]) != (render.W, render.H):
        raise BrandingError(f"BRANDING_OUTRO_SIZE {op['width']}x{op['height']} (need {render.W}x{render.H})")
    if not op["has_audio"]:
        raise BrandingError("BRANDING_OUTRO_NO_AUDIO")
    return {"bug": bug, "sting": sting, "outro": outro, "outro_seconds": op["duration"]}


def _run(cmd, what: str) -> None:
    r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True, timeout=900)
    if r.returncode != 0:
        raise BrandingError(f"BRANDING_FFMPEG {what}: " + (r.stderr or "")[-400:])


_CODEC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart"]


def apply_branding(reel: Path, cfg: Config, workdir: Path) -> Dict:
    """Bug + sting over the start, portrait outro at the end. Returns info dict with 'file'."""
    assets = resolve_assets(cfg)
    workdir.mkdir(parents=True, exist_ok=True)
    reel_seconds = render.probe(reel)["duration"]
    sting_seconds = min(render.audio_duration(assets["sting"]), reel_seconds)
    duck = 10 ** (-abs(cfg.branding_duck_db) / 20.0)
    bug_s = max(0.5, min(cfg.branding_bug_seconds, reel_seconds))
    branded = workdir / "branded.mp4"
    # 1) Bug overlay (fades in/out, top-left) + sting over the ducked opening.
    #    The sting keeps its own mastered level; the reel track ducks below it
    #    for exactly the sting's length, then returns to full level.
    flt = (
        f"[1:v]format=rgba,fade=t=in:st=0:d=0.3:alpha=1,"
        f"fade=t=out:st={max(0.0, bug_s - 0.4):.2f}:d=0.4[bug];"
        f"[0:v][bug]overlay=x={BUG_X}:y={BUG_Y}:enable='lt(t,{bug_s:.2f})'[v];"
        f"[0:a]volume='if(lt(t,{sting_seconds:.2f}),{duck:.3f},1)':eval=frame[ducked];"
        f"[2:a]afade=t=out:st={max(0.0, sting_seconds - 0.3):.2f}:d=0.3[sting];"
        f"[ducked][sting]amix=inputs=2:duration=first:normalize=0,"
        f"alimiter=limit=0.84,aresample=48000,"
        f"aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a]"
    )
    _run(["ffmpeg", "-nostdin", "-y", "-i", reel, "-loop", "1", "-t", f"{bug_s:.2f}", "-i", assets["bug"],
          "-i", assets["sting"], "-filter_complex", flt, "-map", "[v]", "-map", "[a]",
          "-t", f"{reel_seconds:.3f}", "-g", str(render.FPS * 2), *_CODEC, branded], "start")
    # 2) Concatenate the portrait outro (normalized to the reel format first).
    # The output keeps the REEL's file name (the job id): the worker copies
    # this file into the tenant's public dir under its own name, so the
    # published URL carries the job id. A fixed name here ("final.mp4") made
    # every branded job of a tenant share ONE public URL - a later render
    # overwrote the file, and a publish-only pass for an earlier job then
    # posted the wrong job's video (incident 17.12.2026, see worker.py).
    final = workdir / reel.name
    flt2 = (
        f"[1:v]scale={render.W}:{render.H}:force_original_aspect_ratio=decrease,"
        f"pad={render.W}:{render.H}:(ow-iw)/2:(oh-ih)/2,fps={render.FPS},setsar=1,format=yuv420p[ov];"
        f"[1:a]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[oa];"
        f"[0:v][0:a][ov][oa]concat=n=2:v=1:a=1[v][a]"
    )
    _run(["ffmpeg", "-nostdin", "-y", "-i", branded, "-i", assets["outro"],
          "-filter_complex", flt2, "-map", "[v]", "-map", "[a]",
          "-g", str(render.FPS * 2), *_CODEC, final], "outro")
    fp = render.probe(final)
    if (fp["width"], fp["height"]) != (render.W, render.H):
        raise BrandingError(f"BRANDING_FINAL_SIZE {fp['width']}x{fp['height']}")
    return {"applied": True, "file": final, "bug_seconds": round(bug_s, 2),
            "sting_seconds": round(sting_seconds, 2), "duck_db": cfg.branding_duck_db,
            "outro_seconds": round(float(assets["outro_seconds"]), 2),
            "reel_seconds": round(reel_seconds, 2), "final_seconds": round(fp["duration"], 2),
            "assets_dir": str(cfg.branding_path)}
