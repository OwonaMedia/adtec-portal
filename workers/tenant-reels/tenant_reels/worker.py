"""One job: fetch -> render -> (report). In test mode nothing is posted and nothing is sent to social APIs."""
from __future__ import annotations

import dataclasses
import hashlib
import json
import shutil
import subprocess
import traceback
from datetime import datetime, timezone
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


def process_job(job: Dict[str, Any], cfg: Config, *, samples_dir: Optional[Path] = None, public_copy: Optional[bool] = None) -> Dict[str, Any]:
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
        mres = music.make_music(cfg, wd / "music.wav", total + 2, job=job, salt=jid)
        mus, msrc = mres.path, mres.source
        if wav:
            mixed = wd / "mix.wav"
            ducked = music.mix_voice_over_bed(
                mus, wav, mixed, duration=float(total + 1),
                duck_db=cfg.duck_db, voice_over_lu=cfg.voice_over_bed_lu, lead_s=cfg.voice_lead_s)
            if not ducked:
                subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(wav), "-i", str(mus), "-filter_complex",
                                "[0:a]adelay=400|400,apad[v];[1:a]volume=0.22[m];[v][m]amix=inputs=2:duration=longest:normalize=0[o]",
                                "-map", "[o]", "-t", str(total + 1), "-ar", "48000", str(mixed)],
                               check=True, capture_output=True, timeout=300)
            else:
                mres.ducked = True
            audio = mixed
        else:
            audio = mus
        credit = voices.credit_line(vstatus, cfg.piper_model_fr if not decision.is_clone else "")
        caps = voices.credited_captions(job, credit)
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
        cover = render.extract_frame(out, render.cover_time(len(scenes), float(total)), wd / f"{jid}.cover.png")
        public_url = cover_url = ""
        if (not cfg.test_mode) if public_copy is None else public_copy:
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
            "label_proof": proof, "music_source": msrc, "music_meta": mres.as_dict(),
            "scenes": mrep, "platform_ids": {}, "error": None,
            "voice_credit": credit, "captions": caps})
        if not cfg.test_mode:
            pr = pub.publish(cfg, out, caps["default"], public_url, str(job.get("title") or ""), captions=caps)
            result["platform_ids"] = pr.get("platform_ids", {})
            result["status"] = "posted" if result["platform_ids"] else "rendered"
    except pub.PublishBlocked as e:
        result["error"] = str(e)
    except Exception as e:  # noqa: BLE001
        result["error"] = f"{type(e).__name__}: {str(e)[:400]}"
        (wd / "error.trace").write_text(traceback.format_exc()[-3000:])
    (wd / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def _first_sentence(text: str, limit: int = 70) -> str:
    t = " ".join((text or "").split())
    cuts = [i + 1 for i, ch in enumerate(t[:-1]) if ch in ".?!" and t[i + 1] == " "]
    if cuts:
        t = t[:cuts[0]]
    return t[:limit]


def normalize_reel(reel: Dict[str, Any], cfg: Config) -> Dict[str, Any]:
    """Portal reel (docs/REELS.md) -> internal job. voiceMode from the portal is only a hint and is ignored."""
    sc = reel.get("scenes") if isinstance(reel.get("scenes"), dict) else {}
    kws = []
    for it in (sc.get("scenes") or []):
        if isinstance(it, str):
            kws.append(it)
        elif isinstance(it, dict):
            for k in ("query", "search", "keywords", "keyword", "prompt"):
                v = it.get(k)
                kws += [str(x) for x in v] if isinstance(v, list) else ([str(v)] if v else [])
                if v:
                    break
    caps = reel.get("captions") if isinstance(reel.get("captions"), dict) else {}
    br = reel.get("branding") if isinstance(reel.get("branding"), dict) else {}
    script = str(reel.get("script") or "")
    if br.get("wordmark"):
        cfg.brand_name = str(br["wordmark"])[:40]
    if br.get("siteUrl"):
        cfg.site_url = str(br["siteUrl"]).replace("https://", "").replace("http://", "").rstrip("/")[:60]
    return {"id": reel.get("id"), "lang": str(reel.get("lang") or "en").lower(), "author": str(reel.get("authorName") or ""),
            "script": script, "hook": _first_sentence(script), "title": _first_sentence(script),
            "caption": str(caps.get("facebook") or caps.get("instagram") or ""), "captions": caps, "keywords": kws[:6],
            "seconds": int(sc.get("durationMax") or 0) and min(int(sc.get("durationMax")), max(30, int(sc.get("durationMin") or 30)) + 10),
            "lease_until": reel.get("leaseUntil"), "portal_voice_hint": reel.get("voiceMode"), "blog_path": reel.get("blogPath")}


def lease_remaining(job: Dict[str, Any], now: Optional[datetime] = None) -> Optional[float]:
    lu = job.get("lease_until")
    if not lu:
        return None
    try:
        dt = datetime.fromisoformat(str(lu).replace("Z", "+00:00"))
    except ValueError:
        return None
    return (dt - (now or datetime.now(timezone.utc))).total_seconds()


LEASE_MARGIN_S = 120


def portal_payload(res: Dict[str, Any], effective_live: bool) -> Dict[str, Any]:
    ok = res.get("status") in ("rendered", "posted", "test_rendered")
    status = "failed" if not ok else ("published" if (res.get("status") == "posted" and effective_live) else "rendered")
    out: Dict[str, Any] = {"status": status}
    if ok:
        out.update({"videoUrl": res.get("video_url"), "coverUrl": res.get("cover_url"),
                    "durationSeconds": max(1, min(180, int(round(res.get("duration") or 1))))})
        if status == "published" and res.get("platform_ids"):
            out["externalIds"] = {k.replace("_id", ""): v for k, v in res["platform_ids"].items()
                                  if k.replace("_id", "") in ("facebook", "instagram", "youtube", "tiktok")}
        if res.get("voice_credit"):
            out["voiceCredit"] = res["voice_credit"]
            caps = res.get("captions") or {}
            out["captions"] = {k: caps[k] for k in ("facebook", "instagram", "youtube", "tiktok") if k in caps}
    else:
        out["error"] = str(res.get("error") or "unknown error")[:500]
    return out


def run_once(cfg: Config, client: Optional[PortalClient] = None, now=None) -> Dict[str, Any]:
    """Scheduled entry point. Quiet-hours guard first. mode disabled = do nothing. Local REELS_TEST_MODE always wins over a
    portal mode of live: render only, never post."""
    if in_quiet_window(now, cfg.tz):
        return {"status": "skipped", "reason": "quiet_window 00:30-07:00 Europe/Berlin"}
    client = client or PortalClient(cfg)
    try:
        c = client.claim()
    except PortalError as e:
        return {"status": "error", "error": str(e)}
    if c["mode"] == "disabled":
        return {"status": "idle", "reason": "portal mode disabled"}
    if c["reel"] is None:
        return {"status": "idle", "reason": "no job"}
    effective_live = c["mode"] == "live" and not cfg.test_mode
    job = normalize_reel(c["reel"], cfg)
    rem = lease_remaining(job)
    if rem is not None and rem < LEASE_MARGIN_S:
        res = {"id": job["id"], "status": "failed", "error": "LEASE_EXPIRED before render start"}
    else:
        cfg_run = dataclasses.replace(cfg, test_mode=not effective_live)   # never post unless portal=live AND local live
        if rem is not None:
            cfg_run.clone_timeout = int(max(60, min(cfg.clone_timeout, rem - 600)))   # leave time for render + upload
        res = process_job(job, cfg_run, public_copy=effective_live or cfg.report_in_test_mode)
        rem = lease_remaining(job)
        if res.get("status") in ("rendered", "posted", "test_rendered") and rem is not None and rem < 0:
            res = {**res, "status": "failed", "error": "LEASE_EXPIRED after render (portal may have re-claimed the job)"}
    report = res.get("status") == "failed" or effective_live or cfg.report_in_test_mode
    if report:
        try:
            client.post_result(str(job["id"]), portal_payload(res, effective_live))
        except PortalError as e:
            res["report_error"] = str(e)
    return res
