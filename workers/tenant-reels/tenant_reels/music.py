"""Music: owona-music on localhost (same contract as the NDASI reels), synthetic pad as test-mode fallback."""
from __future__ import annotations

import json
import subprocess
import time
import urllib.request
from pathlib import Path
from typing import Optional, Tuple

from .config import Config

TEMPO = {"afrobeats": 105, "amapiano": 112, "hiphop": 90}


def owona_music(cfg: Config, dest: Path, duration: int, seed: int) -> Optional[Path]:
    if not cfg.music_token:
        return None
    h = {"Content-Type": "application/json", "Authorization": f"Bearer {cfg.music_token}", "User-Agent": "tenant-reels/0.1"}
    body = {"genre": cfg.music_genre, "tempo": TEMPO.get(cfg.music_genre, 100), "duration": int(duration),
            "purpose": "social", "voice_over": False, "seed": int(seed)}
    try:
        req = urllib.request.Request(f"{cfg.music_url}/reel/audio/generate", data=json.dumps(body).encode(), headers=h, method="POST")
        with urllib.request.urlopen(req, timeout=90) as r:
            d = json.loads(r.read())
        jid = d.get("job_id") or d.get("task_id") or d.get("id")
        if not jid:
            return None
        if str(d.get("status", "")).lower() not in ("done", "completed", "success"):
            end = time.time() + 90
            while time.time() < end:
                with urllib.request.urlopen(urllib.request.Request(f"{cfg.music_url}/jobs/{jid}", headers=h), timeout=30) as r:
                    st = str(json.loads(r.read()).get("status", "")).lower()
                if st in ("done", "completed", "success"):
                    break
                if st in ("failed", "error", "canceled"):
                    return None
                time.sleep(2)
            else:
                return None
        with urllib.request.urlopen(urllib.request.Request(f"{cfg.music_url}/jobs/{jid}/download", headers=h), timeout=120) as r:
            data = r.read()
        if data[:4] != b"RIFF":
            return None
        dest.write_bytes(data)
        return dest
    except Exception:
        return None


def synth_pad(dest: Path, duration: int) -> Path:
    """Quiet generated pad (test fallback only, never a licensing issue: it is our own sine mix)."""
    chords = [220.0, 277.18, 329.63, 440.0]
    inputs = []
    for f in chords:
        inputs += ["-f", "lavfi", "-i", f"sine=frequency={f}:sample_rate=48000:duration={duration}"]
    flt = "".join(f"[{i}:a]volume=0.12[a{i}];" for i in range(len(chords)))
    flt += "".join(f"[a{i}]" for i in range(len(chords))) + f"amix=inputs={len(chords)}:normalize=0,tremolo=f=0.4:d=0.4,aformat=sample_rates=48000:channel_layouts=stereo[out]"
    subprocess.run(["ffmpeg", "-nostdin", "-y", *inputs, "-filter_complex", flt, "-map", "[out]", "-c:a", "pcm_s16le", str(dest)],
                   check=True, capture_output=True, timeout=120)
    return dest


def make_music(cfg: Config, dest: Path, duration: int, seed: int) -> Tuple[Path, str]:
    got = owona_music(cfg, dest, duration, seed)
    if got:
        return got, "owona-music"
    if cfg.synth_music_ok:
        return synth_pad(dest, duration), "synth_fallback"
    raise RuntimeError("MUSIC_UNAVAILABLE: owona-music failed/not configured (MCP_API_TOKEN) and synth fallback is off")
