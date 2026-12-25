"""Music via owona-music on 127.0.0.1:8001 — same contract as the NDASI/OM reels.

POST /reel/audio/generate (Bearer MCP_API_TOKEN) renders a new bed from the owona-music
grid (own/allowed library, not stock or third-party tracks). A unique seed is always sent:
without it the service returns a bit-identical file. Genre, mood and tempo rotate with a
cooldown (see music_plan). Generation is deferred while NDASI/OM reel slots are running.

A synthetic pad remains a test-mode last resort only. Voice-over ducking lives here so the
speech stays intelligible over the bed.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, time as dtime
from pathlib import Path
from typing import Any, Dict, Optional, Tuple
from zoneinfo import ZoneInfo

from .config import Config
from .music_plan import MusicPlan, choose_music_plan, record_music_plan, tempo_for_genre

# Around NDASI/OM reel (and their music generate) slots — do not start a new job then.
# tenant reel timers (10:30/18:00 and 11:30/21:00) already sit outside these windows.
MUSIC_BUSY: Tuple[Tuple[dtime, dtime], ...] = (
    (dtime(6, 50), dtime(7, 40)),   # NDASI generate 07:00, digest+reel 07:15
    (dtime(7, 50), dtime(8, 25)),   # OM promo reels 08:00
    (dtime(18, 50), dtime(19, 30)), # NDASI reel 19:00
    (dtime(19, 50), dtime(20, 25)), # OM promo reels 20:00
)


def in_music_busy_window(now: Optional[datetime] = None, tz: str = "Europe/Berlin") -> bool:
    z = ZoneInfo(tz)
    cur = datetime.now(z) if now is None else (now.astimezone(z) if now.tzinfo else now.replace(tzinfo=z))
    t = cur.time()
    for a, b in MUSIC_BUSY:
        if a <= t < b:
            return True
    return False


def _busy_wait_seconds(now: Optional[datetime], tz: str) -> int:
    z = ZoneInfo(tz)
    cur = datetime.now(z) if now is None else (now.astimezone(z) if now.tzinfo else now.replace(tzinfo=z))
    t = cur.time()
    for a, b in MUSIC_BUSY:
        if a <= t < b:
            end = cur.replace(hour=b.hour, minute=b.minute, second=0, microsecond=0)
            return max(0, int((end - cur).total_seconds()) + 1)
    return 0


@dataclass
class MusicResult:
    path: Path
    source: str
    genre: str = ""
    tempo: int = 0
    mood: str = ""
    seed: int = 0
    job_id: str = ""
    variant_id: str = ""
    reason: str = ""
    error: str = ""
    ducked: bool = False

    def as_dict(self) -> Dict[str, Any]:
        return {
            "source": self.source, "genre": self.genre, "tempo": self.tempo, "mood": self.mood,
            "seed": self.seed, "job_id": self.job_id, "variant_id": self.variant_id,
            "reason": self.reason, "error": self.error, "ducked": self.ducked,
            "path": str(self.path),
        }


def _headers(cfg: Config) -> Dict[str, str]:
    return {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {cfg.music_token}",
        "User-Agent": "tenant-reels/0.1.6",
    }


def _http_json(url: str, headers: Dict[str, str], data: Optional[bytes] = None, timeout: int = 180) -> Tuple[int, Any]:
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        return e.code, None


def owona_music(cfg: Config, dest: Path, plan: MusicPlan, duration: int) -> MusicResult:
    empty = MusicResult(path=dest, source="", genre=plan.genre, tempo=plan.tempo,
                        mood=plan.mood, seed=plan.seed, variant_id=plan.variant_id, reason=plan.reason)
    if not cfg.music_token:
        empty.error = "missing MCP_API_TOKEN"
        return empty
    body = {
        "genre": plan.genre,
        "tempo": int(plan.tempo),
        "duration": int(duration),
        "purpose": "social",
        "voice_over": False,
        "seed": int(plan.seed),
        "mood": plan.mood,
    }
    try:
        code, data = _http_json(f"{cfg.music_url}/reel/audio/generate", _headers(cfg),
                                data=json.dumps(body).encode(), timeout=cfg.music_timeout)
    except Exception as e:
        empty.error = f"submit {type(e).__name__}"
        return empty
    if code != 200 or not isinstance(data, dict):
        empty.error = f"submit_http_{code}"
        return empty
    jid = data.get("job_id") or data.get("task_id") or data.get("id")
    if not jid:
        empty.error = "no_job_id"
        return empty
    empty.job_id = str(jid)
    ready = str(data.get("status") or "").lower() in ("done", "completed", "success")
    if not ready:
        end = time.time() + cfg.music_timeout
        while time.time() < end:
            try:
                code, st = _http_json(f"{cfg.music_url}/jobs/{jid}", _headers(cfg), timeout=30)
            except Exception:
                time.sleep(2)
                continue
            status = str((st or {}).get("status") or "").lower() if isinstance(st, dict) else ""
            if status in ("done", "completed", "success"):
                ready = True
                break
            if status in ("failed", "error", "canceled"):
                empty.error = f"job_{status}"
                return empty
            time.sleep(2)
        else:
            empty.error = "job_timeout"
            return empty
    try:
        req = urllib.request.Request(f"{cfg.music_url}/jobs/{jid}/download", headers=_headers(cfg))
        with urllib.request.urlopen(req, timeout=120) as r:
            blob = r.read()
    except Exception as e:
        empty.error = f"download {type(e).__name__}"
        return empty
    if not blob or blob[:4] != b"RIFF" or len(blob) < 1000:
        empty.error = "not_wav"
        return empty
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(blob)
    empty.path = dest
    empty.source = "owona-music"
    return empty


def synth_pad(dest: Path, duration: int) -> Path:
    """Quiet generated pad (test fallback only; our own sine mix, not a licensed track)."""
    chords = [220.0, 277.18, 329.63, 440.0]
    inputs = []
    for f in chords:
        inputs += ["-f", "lavfi", "-i", f"sine=frequency={f}:sample_rate=48000:duration={duration}"]
    flt = "".join(f"[{i}:a]volume=0.12[a{i}];" for i in range(len(chords)))
    flt += "".join(f"[a{i}]" for i in range(len(chords))) + (
        f"amix=inputs={len(chords)}:normalize=0,tremolo=f=0.4:d=0.4,"
        f"aformat=sample_rates=48000:channel_layouts=stereo[out]"
    )
    subprocess.run(["ffmpeg", "-nostdin", "-y", *inputs, "-filter_complex", flt, "-map", "[out]",
                    "-c:a", "pcm_s16le", str(dest)], check=True, capture_output=True, timeout=120)
    return dest


def _probe_duration(path: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "default=nw=1:nk=1", str(path)],
                       capture_output=True, text=True, timeout=30)
    try:
        return float((r.stdout or "0").strip() or 0)
    except ValueError:
        return 0.0


def _measure_lufs(path: Path, start: float = 0.0, end: float = 0.0) -> Optional[float]:
    af = "ebur128=framelog=verbose"
    if end > start:
        af = f"atrim=start={start:.3f}:end={end:.3f},{af}"
    r = subprocess.run(["ffmpeg", "-nostdin", "-i", str(path), "-af", af, "-f", "null", "-"],
                       capture_output=True, text=True, timeout=60)
    txt = (r.stderr or "") + (r.stdout or "")
    # last I: line is integrated loudness
    val = None
    for line in txt.splitlines():
        s = line.strip()
        if "I:" in s and "LUFS" in s:
            try:
                val = float(s.split("I:")[1].split("LUFS")[0].strip())
            except (IndexError, ValueError):
                continue
    return val


def mix_voice_over_bed(music: Path, voice: Path, dest: Path, *, duration: float,
                       duck_db: float = 12.0, voice_over_lu: float = 1.0,
                       lead_s: float = 0.4) -> bool:
    """Duck the bed by `duck_db` in the speech window and sit the voice a little above the bed (NDASI mix)."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    vdur = _probe_duration(voice)
    if vdur <= 0.2:
        return False
    vproc = dest.parent / "voice_proc.wav"
    try:
        subprocess.run(
            ["ffmpeg", "-nostdin", "-y", "-i", str(voice), "-af",
             "highpass=f=90,acompressor=threshold=0.125:ratio=3:attack=5:release=80:makeup=1,"
             "aformat=sample_rates=48000:channel_layouts=stereo", str(vproc)],
            check=True, capture_output=True, timeout=120)
        v_lufs = _measure_lufs(vproc)
        bed_lufs = _measure_lufs(music, start=0.0, end=min(duration, max(3.0, _probe_duration(music))))
        if v_lufs is None or bed_lufs is None:
            raise RuntimeError("lufs")
        v_gain_db = (bed_lufs + voice_over_lu) - v_lufs
        a = max(0.0, lead_s - 0.25)
        b = lead_s + vdur + 0.35
        ramp = 0.2
        g = 10 ** (-duck_db / 20.0)
        duck_expr = f"1-({1 - g:.5f})*clip(min((t-{a:.3f})/{ramp},({b:.3f}-t)/{ramp}),0,1)"
        ms = int(round(lead_s * 1000))
        fc = (
            f"[0:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:{duration:.3f},asetpts=PTS-STARTPTS,"
            f"volume='{duck_expr}':eval=frame[bed];"
            f"[1:a]volume={v_gain_db:.2f}dB,adelay={ms}|{ms},apad=whole_dur={duration:.3f},atrim=0:{duration:.3f},"
            f"asetpts=PTS-STARTPTS[spk];"
            f"[bed][spk]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,"
            f"alimiter=limit=0.89:level=disabled[final]"
        )
        subprocess.run(
            ["ffmpeg", "-nostdin", "-y", "-stream_loop", "-1", "-i", str(music), "-i", str(vproc),
             "-filter_complex", fc, "-map", "[final]", "-t", str(duration), "-ac", "2", "-ar", "48000", str(dest)],
            check=True, capture_output=True, timeout=180)
        return dest.is_file() and dest.stat().st_size > 1000
    except Exception:
        # quieter bed + sidechain if the measured duck fails
        try:
            subprocess.run(
                ["ffmpeg", "-nostdin", "-y", "-i", str(voice), "-i", str(music), "-filter_complex",
                 "[0:a]highpass=f=90,adelay=400|400,apad[v];"
                 "[1:a]volume=0.18[m];"
                 "[m][v]sidechaincompress=threshold=0.05:ratio=6:attack=20:release=250[d];"
                 "[v][d]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.89:level=disabled[o]",
                 "-map", "[o]", "-t", str(duration), "-ar", "48000", str(dest)],
                check=True, capture_output=True, timeout=180)
            return dest.is_file() and dest.stat().st_size > 1000
        except Exception:
            return False


def make_music(cfg: Config, dest: Path, duration: int, *,
               job: Optional[Dict[str, Any]] = None, salt: str = "",
               brief: Optional[Dict[str, Any]] = None) -> MusicResult:
    job = job or {}
    forced = ""
    if cfg.music_lock_genre and cfg.music_genre:
        forced = cfg.music_genre.strip().lower()
    hint = str(job.get("music_genre") or job.get("genre") or "").strip().lower()
    if hint in ("afrobeats", "amapiano", "hiphop"):
        forced = hint
    mood_hint = str(job.get("music_mood") or "").strip().lower()
    # Musik-Brief der Regie (director.build_music_brief): Genre-Vorgabe nur,
    # wenn weder Mandanten-Lock noch Job-Hinweis eines setzen; die Stimmung
    # des Briefs gilt, solange der Job keine eigene vorgibt.
    if brief:
        b_genre = str(brief.get("genre") or "").strip().lower()
        if b_genre in ("afrobeats", "amapiano", "hiphop") and not forced:
            forced = b_genre
        b_mood = str(brief.get("mood") or "").strip().lower()
        if b_mood and not mood_hint:
            mood_hint = b_mood
    hist = Path(cfg.music_history_path) if cfg.music_history_path else (cfg.work_dir / ".music_history.json")
    plan = choose_music_plan(
        hist, duration_s=int(duration), recent_n=cfg.music_recent_n,
        forced_genre=forced, forced_mood=mood_hint if mood_hint else "",
    )
    if in_music_busy_window(tz=cfg.tz) and not cfg.music_ignore_busy:
        wait = min(_busy_wait_seconds(None, cfg.tz), 900)
        if wait > 0:
            time.sleep(wait)
        if in_music_busy_window(tz=cfg.tz) and not cfg.music_ignore_busy:
            res = MusicResult(path=dest, source="", genre=plan.genre, tempo=plan.tempo,
                              mood=plan.mood, seed=plan.seed, variant_id=plan.variant_id,
                              reason=plan.reason, error="MUSIC_BUSY_WINDOW")
            if cfg.synth_music_ok:
                synth_pad(dest, duration)
                res.path, res.source = dest, "synth_fallback"
                return res
            raise RuntimeError("MUSIC_BUSY_WINDOW: owona-music left free for NDASI/OM")
    # Phase 4 (Team-Regel Firmin 18.12.2026): Das zentrale Regie/
    # Komponist-Team liefert das Bett (echte Library-Samples,
    # Echt-Noten-Gate) - erst NACH dem Busy-Window-Block oben, damit
    # der Render nicht in NDASI/OM-Slots laeuft. Team-Record
    # (team_music.json neben dest: direction_log + composition_log
    # + Gate) ist der Herkunfts-Beweis; Fehlschlag wird benannt,
    # danach laeuft der bisherige Pfad unveraendert weiter.
    # Schalter TENANT_TEAM_MUSIC, Default an. Geteilte Basis (gilt
    # fuer alle Mandanten; ADTEC bleibt per Timer aus, NHY Test).
    if os.environ.get("TENANT_TEAM_MUSIC", "1").strip() \
            not in {"0", "false", "FALSE", "no"}:
        try:
            from . import team_music as _teammod
            _script = str(job.get("script") or job.get("hook")
                          or job.get("title") or "")
            _sentences = [s.strip() for s in
                          re.split(r"(?<=[.!?])\s+", _script)
                          if s.strip()]
            if not _sentences:
                _sentences = [cfg.tenant_id]
            _per = max(1.0, float(duration) / len(_sentences))
            _team = _teammod.team_music_for(
                _sentences, [_per] * len(_sentences),
                brand=f"tenant:{cfg.tenant_id}",
                genre="Dokumentation",
                theme=str(job.get("title") or job.get("hook") or ""),
                seed=salt or str(plan.seed), dest_dir=dest.parent,
                target_duration_s=float(duration))
            (dest.parent / "team_music.json").write_text(
                json.dumps(
                    {"ok": _team["ok"], "error": _team["error"],
                     "accepted": _team.get("accepted"),
                     "direction_log": _team.get("direction_log"),
                     "composition_log": _team.get("composition_log"),
                     "render_gate": (_team.get("render") or {}).get(
                         "real_notes_gate")},
                    ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8")
            if _team["ok"]:
                shutil.copyfile(_team["path"], dest)
                _comp = _team.get("composition") or {}
                return MusicResult(
                    path=dest, source="composer_team",
                    genre=str(_comp.get("genre") or ""),
                    tempo=int(_comp.get("bpm") or 0),
                    mood=mood_hint, seed=plan.seed,
                    variant_id="team", reason="phase4_team_route")
            print(f"music: team route failed ({_team['error']}) - "
                  f"owona-music path continues", flush=True)
        except Exception as exc:
            print(f"music: team path error {exc!r} - owona-music "
                  f"path continues", flush=True)
    got = owona_music(cfg, dest, plan, duration)
    if got.source == "owona-music":
        record_music_plan(hist, plan, extra={"tenant": cfg.tenant_id, "salt": (salt or "")[:60], "job_id": got.job_id})
        return got
    if cfg.synth_music_ok:
        synth_pad(dest, duration)
        got.path = dest
        got.source = "synth_fallback"
        if not got.error:
            got.error = "owona_unavailable"
        return got
    raise RuntimeError(f"MUSIC_UNAVAILABLE: owona-music failed ({got.error or 'unknown'}) and synth fallback is off")
