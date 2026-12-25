"""One job: fetch -> render -> (report). In test mode nothing is posted;
the only external call is the read-only hashtag lookup, which runs as a
dry run so a test_rendered job carries the same per-platform hashtag
provenance (source + reason) a live publish would produce."""
from __future__ import annotations

import dataclasses
import hashlib
import json
import random
import shutil
import subprocess
import traceback
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

from . import branding, creative, director, media, music, publish as pub, render, speech_fit, voices
from .config import Config
from .hashtag_lookup import derive_topic_terms
from .portal_client import PortalClient, PortalError
from .quiet import in_quiet_window
from .voice_policy import decide_voice, label_kind, label_text, platform_flags


MOTION_TARGET = 0.9


def motion_report(scene_durations_s, kinds) -> Dict[str, Any]:
    """Bewegtbild-Anteil nach Dauer: Summe der Dauern aller "video"-Szenen / Gesamtdauer.
    Ziel 0,9 (agent-hub #4) ist Messwert + Warnung, KEIN hartes Gate."""
    durs = [float(d or 0) for d in (scene_durations_s or [])]
    ks = list(kinds or [])
    total = sum(durs)
    video_s = sum(d for d, k in zip(durs, ks) if k == "video")
    share = round(video_s / total, 4) if total > 0 else 0.0
    return {"target": MOTION_TARGET, "video_scenes": ks.count("video"), "scenes": len(ks),
            "duration_share": share, "ok": bool(total > 0 and share >= MOTION_TARGET)}


def _director_refetch(job: Dict[str, Any], cfg: Config, wd: Path):
    """Ersatz-/Zusatz-Clip fuer die Korrekturen der Regie-Station: erst die
    thematischen Queries des Jobs, dann die Default-Themen, dann die
    Atmosphaeren-Stufe. Used-Buchfuehrung (.stock_used.json) wie in
    pick_scenes, damit Korrektur-Clips nicht sofort wieder rotieren."""
    rng = random.Random(hashlib.sha256(f"director:{job.get('id')}".encode()).hexdigest())
    queries = [str(k) for k in (job.get("keywords") or []) if k] \
        + list(media.DEFAULT_QUERIES) + list(media.ATMOSPHERIC_QUERIES)
    used_path = Path(cfg.work_dir) / media.STOCK_USED_FILE
    state = {"i": 0}

    def refetch(exclude, dest) -> Optional[Dict[str, Any]]:
        dest = wd / "scenes" / Path(dest).name
        while state["i"] < len(queries):
            q = queries[state["i"]]
            state["i"] += 1
            meta = media.fetch_scene_video(q, cfg, dest, rng, used_path=used_path)
            if not meta:
                continue
            clip = f"{meta['provider']}:{meta['id']}"
            if clip in exclude:
                continue
            return {"path": dest, "kind": "video",
                    "source": "atmospheric" if q in media.ATMOSPHERIC_QUERIES else "thematic",
                    "provider": meta["provider"], "clip": clip}
        return None

    return refetch


def dry_run_hashtags(cfg: Config, caption: str, captions, title: str, keywords, lang: str) -> Dict[str, Any]:
    """Test-mode dry run of the publish-time hashtag lookup.

    Returns the same per-platform {"tags", "source", "reason"} record a
    live publish produces, without posting anything. Never raises: even
    a failure of the dry run itself is recorded as provenance
    (source="static", reason="lookup_error"), not as a job failure.
    """
    try:
        _caps, info = pub.enrich_captions(
            cfg, caption, captions=captions, title=title,
            topic_terms=derive_topic_terms(title, keywords), lang=lang)
        return info
    except Exception:  # noqa: BLE001 - provenance must never fail a job
        return {p: {"tags": [], "source": "static", "reason": "lookup_error"} for p in pub.PLATFORMS}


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
    voice_fit = None
    try:
        total = int(job.get("seconds") or cfg.reel_seconds)
        total = max(30, min(45, total))
        # Cutter (Firmin 22.12.2026): Szenenzahl aus dem 5-s-Deckel statt fix cfg.scenes;
        # cfg.scenes bleibt die Untergrenze. Der Stock-Pool waechst entsprechend mit,
        # weil pick_scenes genau cfg.scenes Szenen sammelt.
        want = render.scene_count_for_duration(float(total), minimum=cfg.scenes)
        cfg_scenes = dataclasses.replace(cfg, scenes=want) if want != cfg.scenes else cfg
        scenes, mrep = media.pick_scenes(job, cfg_scenes, wd / "scenes")
        script = str(job.get("script") or job.get("hook") or job.get("title") or "")
        if cfg.voice_fit:
            voice_fit = speech_fit.fit_script(
                script, lambda text, dest: voices.synthesize(cfg, decision, author, text, dest), wd,
                video_seconds=float(total), target_share=cfg.voice_share, tails=speech_fit.DEFAULT_TAILS,
                duration_of=render.audio_duration)
            script = voice_fit["text"]
            wav, vstatus = voice_fit["wav"], voice_fit["status"]
            if wav and Path(wav) != wd / "voice.wav":
                shutil.copy2(wav, wd / "voice.wav")
                wav = wd / "voice.wav"
        else:
            wav, vstatus = voices.synthesize(cfg, decision, author, script, wd / "voice.wav")
        pause_info = None
        if wav and cfg.voice_fit and cfg.voice_pause_max > 0:
            before = render.audio_duration(wav)
            if before > 0.55 * total:
                compact = wd / "voice_compact.wav"
                if speech_fit.compress_pauses(Path(wav), compact, max_pause=cfg.voice_pause_max):
                    after = render.audio_duration(compact)
                    if 0 < after < before:
                        shutil.copy2(compact, wd / "voice.wav")
                        wav = wd / "voice.wav"
                        pause_info = {"before": round(before, 2), "after": round(after, 2), "max_pause": cfg.voice_pause_max}
        if wav:
            vd = render.audio_duration(wav)
            if vd > 43.5:
                raise RuntimeError(f"VOICE_TOO_LONG {vd:.1f}s (script must fit 45 s)")
            total = max(total, min(45, int(vd + 2.5) + 1))
            # Die echte Stimme kann den Job nach dem Szenen-Sammeln verlaengern -
            # dann verlangt der Deckel mehr Szenen, als gesammelt wurden.
            want = render.scene_count_for_duration(float(total), minimum=cfg.scenes)
            if len(scenes) < want:
                scenes, mrep = media.top_up_scenes(scenes, mrep, want)
        # Regie-Station (Firmin 23.12.2026): Shotlist + Plan-Pruefung VOR dem
        # Render. Korrigiert Wiederholungen/Deckel an der Station, stoppt bei
        # Hart-Regel-Widerspruch ehrlich (DirectionBlocked -> Job-Fehler) und
        # gibt den Musik-Brief an den Komponisten weiter.
        try:
            scenes, mrep, dlog = director.direct(
                job, cfg, scenes, mrep, total_s=float(total),
                refetch_fn=_director_refetch(job, cfg, wd))
        except director.DirectionBlocked as e:
            if getattr(e, "log", None):
                (wd / "direction_log.json").write_text(
                    json.dumps(e.log, ensure_ascii=False, indent=2), encoding="utf-8")
            raise
        (wd / "direction_log.json").write_text(json.dumps(dlog, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"worker: REGIE tenant={cfg.tenant_id} job={jid} Szenen={len(dlog['shotlist'])} "
              f"Korrekturen={len(dlog['corrections'])} Befunde={len(dlog['findings'])} "
              f"Musik-Brief: Genre={dlog['music_brief']['genre'] or 'Rotation'} "
              f"Stimmung={dlog['music_brief']['mood']} Tempo={dlog['music_brief']['tempo']}", flush=True)
        mres = music.make_music(cfg, wd / "music.wav", total + 2, job=job, salt=jid,
                                brief=dlog["music_brief"])
        mus, msrc = mres.path, mres.source
        dlog["music_result"] = mres.as_dict()
        (wd / "direction_log.json").write_text(json.dumps(dlog, ensure_ascii=False, indent=2), encoding="utf-8")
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
        credit = voices.credit_line(vstatus, cfg.piper_model_fr)
        caps = voices.credited_captions(job, credit)
        kind = label_kind(decision, voice_used=bool(wav))
        label = label_text(kind, lang)
        endcard = f"{cfg.brand_name}\n{cfg.site_url}".strip()
        out = wd / f"{jid}.mp4"
        # Kreativ-Stufe (Firmin 24.12.2026): deterministischer Plan aus dem
        # Regie-/Schnitt-Plan (Saetze des Skripts + Job-Keywords als
        # Themenwechsel) - Uebergangs-Bibliothek, Grading, Bauchbinden.
        # Aendert keine Szenen-Auswahl und keine Gates; der Plan landet als
        # "creative" im Job-Report.
        kw_raw = job.get("keywords") or []
        kw_list = [kw_raw] if isinstance(kw_raw, str) else [str(k) for k in kw_raw if str(k).strip()]
        cplan = creative.build_creative_plan(
            len(scenes), float(total), script, kw_list,
            title=str(job.get("title") or job.get("hook") or ""), subtitle=cfg.brand_name)
        rr = render.render(scenes, audio, out, total=float(total), hook=str(job.get("hook") or job.get("title") or ""),
                           label=label, endcard=endcard, workdir=wd / "render", creative=cplan)
        if rr.get("creative"):
            _types = [t["type"] for t in rr["creative"].get("transitions") or []]
            _lts = [lt for lt in rr["creative"].get("lower_thirds") or [] if lt.get("applied")]
            print(f"worker: CREATIVE tenant={cfg.tenant_id} job={jid} Uebergaenge={_types} "
                  f"Bauchbinden={len(_lts)} Look={rr['creative']['grade']['name']}", flush=True)
        cut = render.cut_metrics(rr.get("scene_durations_s"))
        print(f"worker: CUTTER tenant={cfg.tenant_id} job={jid} Szenen={cut['scenes']} "
              f"Schnitte/Min={cut['cuts_per_min']} laengste Szene={cut['longest_scene_s']}s "
              f"Deckel={cut['scene_cap_s']}s eingehalten={cut['cap_ok']} - Messwert, kein Gate",
              flush=True)
        motion = motion_report(rr.get("scene_durations_s"), mrep.get("kinds"))
        if not motion["ok"]:
            print(f"worker: MOTION_WARN tenant={cfg.tenant_id} job={jid} Bewegtbild-Anteil nach Dauer "
                  f"{motion['duration_share']:.2f} unter Ziel {motion['target']:.2f} "
                  f"({motion['video_scenes']}/{motion['scenes']} Video-Szenen) - kein Gate, Statusfluss unveraendert",
                  flush=True)
        p = rr["probe"]
        if (p["width"], p["height"]) != (1080, 1920) or not (30 <= p["duration"] <= 45.5):
            raise RuntimeError(f"RENDER_GUARD size/duration {p['width']}x{p['height']} {p['duration']:.2f}s")
        proof = render.verify_label(out, label, wd / "render")
        if not proof["ok"]:
            raise RuntimeError("LABEL_GUARD: AI notice not verified in the picture")
        # Branding comes AFTER all reel guards (RENDER_GUARD + LABEL_GUARD ran on the
        # pure reel above): bug + sting at the start, portrait outro at the end.
        # The published/reported file is the branded one; its duration is reel + outro.
        brand_info: Dict[str, Any] = {"enabled": bool(cfg.branding_enabled), "applied": False}
        if cfg.branding_enabled:
            bi = branding.apply_branding(out, cfg, wd / "branding")
            brand_info = {"enabled": True, **{k: v for k, v in bi.items() if k != "file"}}
            out = bi["file"]
            p = render.probe(out)
        cover = render.extract_frame(out, render.cover_time(len(scenes), float(total)), wd / f"{jid}.cover.png")
        public_url = cover_url = ""
        if (not cfg.test_mode) if public_copy is None else public_copy:
            cfg.public_dir.mkdir(parents=True, exist_ok=True)
            # The public file name is ALWAYS the job id, never the processing
            # step's file name: branding used to hand back "final.mp4" for
            # every job, so all jobs of a tenant shared one public URL and a
            # later render silently replaced the video that a publish-only
            # pass then posted for an earlier job (17.12.2026: the FR roofing
            # job f40c81a0 posted the EN video of job b6c98fb4 on Threads and
            # YouTube). The portal stores this URL per job row; it must stay
            # stable and unique per job for the row's whole life.
            public_name = f"{jid}.mp4"
            shutil.copy2(out, cfg.public_dir / public_name)
            jpg = cfg.public_dir / f"{jid}.cover.jpg"
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(cover), str(jpg)], check=True, capture_output=True)
            public_url, cover_url = f"{cfg.public_base_url}/{public_name}", f"{cfg.public_base_url}/{jpg.name}"
        if samples_dir:
            samples_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(cover, samples_dir / f"{cfg.tenant_id}_{lang}_{jid}_cover.png")
        result.update({
            "status": "test_rendered" if cfg.test_mode else "rendered",
            "duration": round(p["duration"], 2), "width": p["width"], "height": p["height"],
            "video_file": str(out), "cover_file": str(cover), "video_url": public_url, "cover_url": cover_url,
            "voice_used": bool(wav), "voice_status": vstatus, "label_kind": kind, "label_text": label,
            "branding": brand_info,
            "label_proof": proof, "music_source": msrc, "music_meta": mres.as_dict(),
            "scenes": mrep, "motion": motion, "cut": cut, "direction": dlog,
            "creative": rr.get("creative"), "platform_ids": {}, "error": None,
            "voice_credit": credit, "captions": caps})
        if voice_fit is not None:
            result["voice_fit"] = {"share": round(voice_fit["share"], 3), "speech_seconds": round(voice_fit["duration"], 2),
                                   "video_seconds": float(total), "script_chars": len(script),
                                   "candidates": voice_fit.get("candidates"), "attempts": voice_fit["attempts"]}
            if wav:
                final = render.audio_duration(wav)
                result["voice_fit"]["speech_seconds_final"] = round(final, 2)
                result["voice_fit"]["share_final"] = round(final / float(total), 3)
            if pause_info:
                result["voice_fit"]["pause_compression"] = pause_info
        if cfg.test_mode:
            # Dry run of the publish-time hashtag lookup: no posting, but
            # the per-platform source + reason lands in result.json, so a
            # test-mode run proves which tags each platform WOULD get.
            result["hashtag_lookup"] = dry_run_hashtags(
                cfg, caps["default"], caps, str(job.get("title") or ""), job.get("keywords"), lang)
        if not cfg.test_mode:
            pr = pub.publish(cfg, out, caps["default"], public_url, str(job.get("title") or ""), captions=caps,
                             topic_terms=derive_topic_terms(str(job.get("title") or ""), job.get("keywords")), lang=lang)
            result["platform_ids"] = pr.get("platform_ids", {})
            # Only logged in the worker result; portal_payload() does NOT
            # forward this - the portal result schema stays unchanged.
            result["hashtag_lookup"] = pr.get("hashtag_lookup", {})
            result["status"] = "posted" if result["platform_ids"] else "rendered"
    except pub.PublishBlocked as e:
        result["error"] = str(e)
    except Exception as e:  # noqa: BLE001
        result["error"] = f"{type(e).__name__}: {str(e)[:400]}"
        (wd / "error.trace").write_text(traceback.format_exc()[-3000:])
    (wd / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def _download(url: str, dest: Path, timeout: int = 300) -> int:
    req = urllib.request.Request(url, headers={"User-Agent": "tenant-reels/0.1"})
    with urllib.request.urlopen(req, timeout=timeout) as r, open(dest, "wb") as f:
        shutil.copyfileobj(r, f)
    return dest.stat().st_size


def publish_only_job(job: Dict[str, Any], cfg: Config, *, downloader=None) -> Dict[str, Any]:
    """Publish-only pass for an already rendered reel: download the stored
    file and post it - never render, and never re-post a platform that
    already has an external id. In test mode nothing is downloaded or
    posted; the stored media is only echoed back as test_rendered."""
    jid = safe_id(job.get("id"))
    existing = {str(k): str(v) for k, v in (job.get("external_ids") or {}).items() if v}
    result: Dict[str, Any] = {"id": job.get("id"), "tenant": cfg.tenant_id, "status": "failed", "error": None,
                              "publish_only": True, **platform_flags()}
    result.update({"video_url": str(job.get("video_url") or ""), "cover_url": str(job.get("cover_url") or ""),
                   "duration": job.get("duration_seconds") or 0,
                   "platform_ids": {f"{k}_id": v for k, v in existing.items()}})
    if cfg.test_mode:
        # Same dry run as process_job: prove the hashtag provenance for
        # the stored captions without downloading or posting anything.
        caps0 = job.get("captions") if isinstance(job.get("captions"), dict) else {}
        caps0 = {**caps0, "default": caps0.get("facebook") or caps0.get("instagram") or str(job.get("caption") or "")}
        result["hashtag_lookup"] = dry_run_hashtags(
            cfg, caps0["default"], caps0, str(job.get("title") or ""), job.get("keywords"),
            str(job.get("lang") or "en"))
        result["status"] = "test_rendered"
        return result
    wd = cfg.work_dir / "jobs" / jid
    try:
        if not result["video_url"]:
            raise RuntimeError("PUBLISH_ONLY_NO_VIDEO_URL")
        shutil.rmtree(wd, ignore_errors=True)
        wd.mkdir(parents=True, exist_ok=True)
        video = wd / f"{jid}.mp4"
        size = (downloader or _download)(result["video_url"], video, max(120, cfg.http_timeout))
        if not video.is_file() or size <= 0:
            raise RuntimeError("PUBLISH_ONLY_DOWNLOAD_EMPTY")
        caps = job.get("captions") if isinstance(job.get("captions"), dict) else {}
        caps = {**caps, "default": caps.get("facebook") or caps.get("instagram") or str(job.get("caption") or "")}
        pr = pub.publish(cfg, video, caps["default"], result["video_url"], str(job.get("title") or ""), captions=caps,
                         topic_terms=derive_topic_terms(str(job.get("title") or ""), job.get("keywords")),
                         lang=str(job.get("lang") or "en"), skip_platforms=frozenset(existing))
        result["platform_ids"] = {**result["platform_ids"], **pr.get("platform_ids", {})}
        result["hashtag_lookup"] = pr.get("hashtag_lookup", {})
        result["skipped_platforms"] = pr.get("skipped", sorted(existing))
        result["status"] = "posted" if pr.get("platform_ids") else "rendered"
    except pub.PublishBlocked as e:
        result["error"] = str(e)
    except Exception as e:  # noqa: BLE001
        result["error"] = f"{type(e).__name__}: {str(e)[:400]}"
        if wd.exists():
            (wd / "error.trace").write_text(traceback.format_exc()[-3000:])
    if wd.exists():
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
    ext = reel.get("externalIds") if isinstance(reel.get("externalIds"), dict) else {}
    ext = {str(k): str(v) for k, v in ext.items() if isinstance(v, str) and v}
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
            "lease_until": reel.get("leaseUntil"), "claimed_at": reel.get("claimedAt"),
            "portal_voice_hint": reel.get("voiceMode"), "blog_path": reel.get("blogPath"),
            "publish_only": bool(reel.get("publishOnly")), "video_url": str(reel.get("videoUrl") or ""),
            "cover_url": str(reel.get("coverUrl") or ""), "duration_seconds": reel.get("durationSeconds"),
            "external_ids": ext}


def lease_remaining(job: Dict[str, Any], now: Optional[datetime] = None) -> Optional[float]:
    lu = job.get("lease_until")
    if not lu:
        return None
    try:
        dt = datetime.fromisoformat(str(lu).replace("Z", "+00:00"))
    except ValueError:
        return None
    return (dt - (now or datetime.now(timezone.utc))).total_seconds()


def portal_payload(res: Dict[str, Any], effective_live: bool) -> Dict[str, Any]:
    ok = res.get("status") in ("rendered", "posted", "test_rendered")
    status = "failed" if not ok else ("published" if (res.get("status") == "posted" and effective_live) else "rendered")
    out: Dict[str, Any] = {"status": status}
    if ok:
        out.update({"videoUrl": res.get("video_url"), "coverUrl": res.get("cover_url"),
                    "durationSeconds": max(1, min(180, int(round(res.get("duration") or 1))))})
        if status == "published" and res.get("platform_ids"):
            # "threads" must be in this list: publish() collects threads_id
            # like the other ids, and without forwarding it a Threads-only
            # success reported "published" with externalIds={} (17.12.2026) -
            # the portal row then looks unposted and stays re-claimable.
            out["externalIds"] = {k.replace("_id", ""): v for k, v in res["platform_ids"].items()
                                  if k.replace("_id", "") in ("facebook", "instagram", "youtube", "tiktok", "threads")}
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
    if rem is not None and rem < 0:
        # Nur der tote Claim (Lease schon bei Ankunft der Antwort abgelaufen,
        # z. B. Uhren-Versatz) stoppt vor dem Render. Ein Ablauf WAEHREND des
        # Renders ist dagegen normal: Das Portal entscheidet anhand der
        # Claim-Epoche (claimed_at), ob die Meldung noch zu diesem Claim gehoert.
        res = {"id": job["id"], "status": "failed", "error": "LEASE_EXPIRED before render start"}
    elif job.get("publish_only"):
        cfg_run = dataclasses.replace(cfg, test_mode=not effective_live)   # never post unless portal=live AND local live
        res = publish_only_job(job, cfg_run)
    else:
        cfg_run = dataclasses.replace(cfg, test_mode=not effective_live)   # never post unless portal=live AND local live
        res = process_job(job, cfg_run, public_copy=effective_live or cfg.report_in_test_mode)
    report = res.get("status") == "failed" or effective_live or cfg.report_in_test_mode
    if report:
        payload = portal_payload(res, effective_live)
        if job.get("claimed_at"):
            payload["claimedAt"] = job["claimed_at"]
        try:
            client.post_result(str(job["id"]), payload)
        except PortalError as e:
            if getattr(e, "status", None) == 409 and res.get("status") != "failed":
                # Das Portal hat die Meldung als veraltet abgelehnt: Ein neuer
                # Claim besitzt die Zeile inzwischen. Lokal als Lease-Verlust
                # fuehren; die Zeile gehoert dem neuen Claim, nichts ueberschreiben.
                res = {**res, "status": "failed",
                       "error": "LEASE_EXPIRED (portal re-claimed the job)"}
            else:
                res["report_error"] = str(e)
    return res

