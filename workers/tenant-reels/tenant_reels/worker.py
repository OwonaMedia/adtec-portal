"""One job: fetch -> render -> (report). In test mode nothing is posted and nothing is sent to social APIs."""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import traceback
from pathlib import Path
from typing import Any, Dict, Optional

from . import media, music, publish as pub, render, voices
from .config import Config
from .portal_client import PortalClient, PortalError
from .quiet import in_quiet_window
from .voice_policy import decide_voice, label_kind, label_text, platform_flags


def safe_id(job_id: Any) -> str:
    s = "".join(c for c in str(job_id) if c.isalnum() or c in "-_")[:48]
    return s or hashlib.sha1(str(job_id).encode()).hexdigest()[:12]


def process_job(job: Dict[str, Any], cfg: Config, *, samples_dir: Optional[Path] = None) -> Dict[str, Any]:
    jid = safe_id(job.get("id"))
    wd = cfg.work_dir / "jobs" / jid
    shutil.rmtree(wd, ignore_errors=True)
    wd.mkdir(parents=True, exist_ok=True)
    lang = str(job.get("lang") or "en").lower()
    author = str(job.get("author") or "")
    decision = decide_voice(author, lang)   # the job can never pick the mode itself
    result: Dict[str, Any] = {"id": job.get("id"), "tenant": cfg.tenant_id, "status": "failed", "error": None,
                              "voice_mode": decision.mode, "voice_reason": decision.reason, **platform_flags()}
    try:
        total = int(job.get("seconds") or cfg.reel_seconds)
        total = max(30, min(45, total))
        scenes, mrep = media.pick_scenes(job, cfg, wd / "scenes")
        script = str(job.get("script") or job.get("hook") or job.get("title") or "")
        wav, vstatus = voices.synthesize(cfg, decision, author, script, wd / "voice.wav")
        if wav:
            vd = render.audio_duration(wav)
            if vd > 43.5:
                raise RuntimeError(f"VOICE_TOO_LONG {vd:.1f}s (script must fit 45 s)")
            total = max(total, min(45, int(vd + 2.5) + 1))
        mus, msrc = music.make_music(cfg, wd / "music.wav", total + 2, int(hashlib.sha256(jid.encode()).hexdigest()[:6], 16))
        if wav:
            mixed = wd / "mix.wav"
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(wav), "-i", str(mus), "-filter_complex",
                            "[0:a]adelay=400|400,apad[v];[1:a]volume=0.22[m];[v][m]amix=inputs=2:duration=longest:normalize=0[o]",
                            "-map", "[o]", "-t", str(total + 1), "-ar", "48000", str(mixed)],
                           check=True, capture_output=True, timeout=300)
            audio = mixed
        else:
            audio = mus
        kind = label_kind(decision, voice_used=bool(wav))
        label = label_text(kind, lang)
        endcard = f"{cfg.brand_name}\n{cfg.site_url}".strip()
        out = wd / f"{jid}.mp4"
        rr = render.render(scenes, audio, out, total=float(total), hook=str(job.get("hook") or job.get("title") or ""),
                           label=label, endcard=endcard, workdir=wd / "render")
        p = rr["probe"]
        if (p["width"], p["height"]) != (1080, 1920) or not (30 <= p["duration"] <= 45.5):
            raise RuntimeError(f"RENDER_GUARD size/duration {p['width']}x{p['height']} {p['duration']:.2f}s")
        proof = render.verify_label(out, label, wd / "render")
        if not proof["ok"]:
            raise RuntimeError("LABEL_GUARD: AI notice not verified in the picture")
        cover = render.extract_frame(out, min(total * 0.4, total - 4), wd / f"{jid}.cover.png")
        public_url = cover_url = ""
        if not cfg.test_mode:
            cfg.public_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(out, cfg.public_dir / out.name)
            jpg = cfg.public_dir / f"{jid}.cover.jpg"
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(cover), str(jpg)], check=True, capture_output=True)
            public_url, cover_url = f"{cfg.public_base_url}/{out.name}", f"{cfg.public_base_url}/{jpg.name}"
        if samples_dir:
            samples_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(cover, samples_dir / f"{cfg.tenant_id}_{lang}_{jid}_cover.png")
        result.update({
            "status": "test_rendered" if cfg.test_mode else "rendered",
            "duration": round(p["duration"], 2), "width": p["width"], "height": p["height"],
            "video_file": str(out), "cover_file": str(cover), "video_url": public_url, "cover_url": cover_url,
            "voice_used": bool(wav), "voice_status": vstatus, "label_kind": kind, "label_text": label,
            "label_proof": proof, "music_source": msrc, "scenes": mrep, "platform_ids": {}, "error": None})
        if not cfg.test_mode:
            pr = pub.publish(cfg, out, str(job.get("caption") or job.get("title") or ""), public_url, str(job.get("title") or ""))
            result["platform_ids"] = pr.get("platform_ids", {})
            result["status"] = "posted" if result["platform_ids"] else "rendered"
    except pub.PublishBlocked as e:
        result["error"] = str(e)
    except Exception as e:  # noqa: BLE001
        result["error"] = f"{type(e).__name__}: {str(e)[:400]}"
        (wd / "error.trace").write_text(traceback.format_exc()[-3000:])
    (wd / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def run_once(cfg: Config, client: Optional[PortalClient] = None, now=None) -> Dict[str, Any]:
    """Scheduled entry point. Quiet-hours guard first; test mode never reports to the portal unless explicitly enabled."""
    if in_quiet_window(now, cfg.tz):
        return {"status": "skipped", "reason": "quiet_window 00:30-07:00 Europe/Berlin"}
    client = client or PortalClient(cfg)
    try:
        job = client.next_job()
    except PortalError as e:
        return {"status": "error", "error": str(e)}
    if job is None:
        return {"status": "idle", "reason": "no job"}
    res = process_job(job, cfg)
    if (not cfg.test_mode) or cfg.report_in_test_mode:
        try:
            client.post_result(str(job["id"]), {k: res.get(k) for k in (
                "status", "video_url", "cover_url", "duration", "platform_ids", "error",
                "is_ai_generated", "containsSyntheticMedia", "voice_mode")})
        except PortalError as e:
            res["report_error"] = str(e)
    return res
