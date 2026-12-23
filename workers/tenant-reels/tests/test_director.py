"""Regie-Station (Firmin 23.12.2026): Shotlist mit Begruendungen, Plan-Pruefung
gegen die harten Regeln (Cutter-Deckel, keine Clip-Wiederholung, Branding),
Korrekturen an der Station, Musik-Brief an den Komponisten und Befunde an
Repair (C3-Bridge, Schatten-Modus)."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest
from tenant_reels import director, media, music
from tenant_reels.config import Config
from tenant_reels.music_plan import MusicPlan

FIX = Path(__file__).resolve().parent.parent / "fixtures" / "jobs"
JOB = {"id": "dir-test-0001", "lang": "en", "title": "Strong blocks for a strong house",
       "script": "Check the strength rating before you buy.", "keywords": ["concrete blocks"]}


def cfg(tmp_path, **over):
    env = {"TENANT_ID": "nhy", "TR_WORK_DIR": str(tmp_path / "work")}
    env.update(over)
    return Config.from_env(env)


def report_for(clips, sources=None):
    n = len(clips)
    return {"kinds": ["video"] * n, "scene_source": sources or ["thematic"] * n,
            "scene_provider": ["pexels_video"] * n, "scene_clip": list(clips),
            "video": n, "pixabay": 0}


def scenes(n, base="s"):
    return [Path(f"{base}{i}.mp4") for i in range(n)]


def fresh_refetch(counter):
    def refetch(exclude, dest):
        counter["n"] += 1
        uid = f"pexels_video:fresh{counter['n']}"
        return {"path": dest, "kind": "video", "source": "thematic",
                "provider": "pexels_video", "clip": uid}
    return refetch


# ------------------------------------------------------------------ Shotlist

def test_shotlist_with_reasons_and_brief(tmp_path):
    clips = [f"pexels_video:{100 + i}" for i in range(8)]
    sc, rep, log = director.direct(JOB, cfg(tmp_path), scenes(8), report_for(clips), total_s=40.0)
    assert len(sc) == 8 and log["corrections"] == [] and log["findings"] == []
    shot = log["shotlist"]
    assert len(shot) == 8
    assert all(s["goal"] and s["fit"] and s["clip"] for s in shot)
    assert shot[0]["goal"].startswith("Eroeffnung")
    checks = {c["rule"]: c for c in log["checks"]}
    assert checks["scene_cap_5s"]["ok"] and checks["scene_cap_5s"]["longest_scene_s"] <= 5.0
    assert checks["no_clip_repeat"]["ok"] and checks["no_clip_repeat"]["distinct"] == 8
    assert checks["branding"]["ok"]
    brief = log["music_brief"]
    assert brief["genre"] == "" and brief["genre_source"] == "composer_rotation"
    assert brief["mood"] == "upbeat" and brief["tempo"] == 104 and brief["duration_s"] == 42
    assert brief["voice_over"] is True


def test_atmospheric_fit_reason_and_warm_mood(tmp_path):
    clips = [f"pexels_video:{200 + i}" for i in range(8)]
    sources = ["atmospheric"] * 5 + ["thematic"] * 3
    _sc, _rep, log = director.direct(JOB, cfg(tmp_path), scenes(8),
                                     report_for(clips, sources), total_s=40.0)
    assert "Atmosphaeren-Regel" in log["shotlist"][0]["fit"]
    assert log["music_brief"]["mood"] == "warm"


def test_music_brief_tenant_lock(tmp_path):
    c = cfg(tmp_path, TR_MUSIC_LOCK_GENRE="1", TR_MUSIC_GENRE="hiphop")
    clips = [f"pexels_video:{300 + i}" for i in range(8)]
    _sc, _rep, log = director.direct(JOB, c, scenes(8), report_for(clips), total_s=40.0)
    brief = log["music_brief"]
    assert brief["genre"] == "hiphop" and brief["genre_source"] == "tenant_lock"
    assert brief["mood"] == "driving"


# -------------------------------------------------------------- Wiederholung

def test_repetition_corrected_by_refetch(tmp_path):
    clips = ["pexels_video:1", "pexels_video:1", "pexels_video:2"]
    counter = {"n": 0}
    sc, rep, log = director.direct(JOB, cfg(tmp_path), scenes(3), report_for(clips),
                                   total_s=12.0, refetch_fn=fresh_refetch(counter))
    checks = {c["rule"]: c for c in log["checks"]}
    assert checks["no_clip_repeat"]["ok"] and checks["no_clip_repeat"]["distinct"] == 3
    assert rep["scene_clip"][1] == "pexels_video:fresh1"
    assert any(c["rule"] == "no_repeat" and c["action"] == "scene_replaced" for c in log["corrections"])
    assert Path(sc[1]).name.startswith("scene_director_")


def test_repetition_unavoidable_is_honest(tmp_path):
    clips = ["pexels_video:1", "pexels_video:1", "pexels_video:2"]
    _sc, _rep, log = director.direct(JOB, cfg(tmp_path), scenes(3), report_for(clips),
                                     total_s=12.0, refetch_fn=None)
    checks = {c["rule"]: c for c in log["checks"]}
    rep_check = checks["no_clip_repeat"]
    assert rep_check["ok"] is False and len(rep_check["unavoidable"]) == 1
    assert rep_check["unavoidable"][0]["clip"] == "pexels_video:1"
    assert any(f["code"] == "clip_repeat_unavoidable" for f in log["findings"])


# --------------------------------------------------------------------- Deckel

def test_cap_correction_adds_scenes(tmp_path):
    clips = [f"pexels_video:{400 + i}" for i in range(5)]
    counter = {"n": 0}
    sc, _rep, log = director.direct(JOB, cfg(tmp_path), scenes(5), report_for(clips),
                                    total_s=40.0, refetch_fn=fresh_refetch(counter))
    assert len(sc) == 8
    checks = {c["rule"]: c for c in log["checks"]}
    assert checks["scene_cap_5s"]["ok"]
    assert sum(1 for c in log["corrections"] if c["action"] == "scene_added") == 3


def test_cap_blocked_when_pool_empty(tmp_path):
    clips = [f"pexels_video:{500 + i}" for i in range(5)]
    with pytest.raises(director.DirectionBlocked) as ei:
        director.direct(JOB, cfg(tmp_path), scenes(5), report_for(clips),
                        total_s=40.0, refetch_fn=None)
    assert "DIRECTION_GUARD" in str(ei.value)
    assert ei.value.log is not None
    assert any(f["code"] == "scene_cap_violation" for f in ei.value.log["findings"])


# ------------------------------------------------------------------- Branding

def test_branding_blocked_when_incomplete():
    c = Config(tenant_id="nhy", branding_enabled=True, brand_name="", site_url="")
    clips = [f"pexels_video:{600 + i}" for i in range(3)]
    with pytest.raises(director.DirectionBlocked) as ei:
        director.direct(JOB, c, scenes(3), report_for(clips), total_s=12.0)
    checks = {x["rule"]: x for x in ei.value.log["checks"]}
    assert checks["branding"]["ok"] is False and checks["branding"]["missing"] == ["brand_name"]


def test_branding_without_site_is_finding_not_block(tmp_path):
    # Bestehender Vertrag (test_branding/test_job_video_url): Branding laeuft
    # auch ohne TR_SITE_URL - die Endkarte zeigt dann nur die Marke.
    c = cfg(tmp_path, TR_BRANDING_ENABLED="1")
    assert c.branding_enabled and c.brand_name and not c.site_url
    clips = [f"pexels_video:{650 + i}" for i in range(3)]
    _sc, _rep, log = director.direct(JOB, c, scenes(3), report_for(clips), total_s=12.0)
    checks = {x["rule"]: x for x in log["checks"]}
    assert checks["branding"]["ok"] is True
    assert any(f["code"] == "branding_site_missing" for f in log["findings"])


# ------------------------------------------------- Plausibilitaet + Repair

class FakeMemory:
    def __init__(self, system):
        self.system = system
        self.cases = []

    def record_case(self, **kw):
        self.cases.append(kw)
        return f"mem:{self.system}:case:{len(self.cases)}"


class FakeConsult:
    def __init__(self):
        self.memories = {}

    def get_memory(self, system):
        return self.memories.setdefault(system, FakeMemory(system))


def test_plausibility_reported_to_repair_in_shadow(tmp_path, monkeypatch):
    fake = FakeConsult()
    monkeypatch.setattr(director, "_load_repair_consult", lambda: fake)
    c = cfg(tmp_path, REPAIR_CONSULT_MODE="shadow")
    clips = [f"pexels_video:{700 + i}" for i in range(3)]
    _sc, _rep, log = director.direct({}, c, scenes(3), report_for(clips), total_s=12.0)
    codes = {f["code"] for f in log["findings"]}
    assert {"empty_text", "no_topic_terms"} <= codes
    assert log["repair"]["status"] == "reported"
    assert log["repair"]["ref"].startswith("mem:tenant-nhy:case:")
    mem = fake.memories["tenant-nhy"]
    assert len(mem.cases) == 1 and mem.cases[0]["signature"] == director.SIGNATURE
    assert mem.cases[0]["stage"] == "direction"


def test_repair_off_by_default(tmp_path, monkeypatch):
    fake = FakeConsult()
    monkeypatch.setattr(director, "_load_repair_consult", lambda: fake)
    clips = [f"pexels_video:{800 + i}" for i in range(3)]
    _sc, _rep, log = director.direct({}, cfg(tmp_path), scenes(3), report_for(clips), total_s=12.0)
    assert log["repair"]["status"] == "off" and fake.memories == {}


def test_repair_unavailable_is_honest(tmp_path, monkeypatch):
    monkeypatch.setattr(director, "_load_repair_consult", lambda: None)
    c = cfg(tmp_path, REPAIR_CONSULT_MODE="shadow")
    clips = [f"pexels_video:{900 + i}" for i in range(3)]
    _sc, _rep, log = director.direct({}, c, scenes(3), report_for(clips), total_s=12.0)
    assert log["repair"]["status"] == "unavailable"


# ---------------------------------------------------------------- Musik-Brief

def test_make_music_uses_brief(tmp_path, monkeypatch):
    captured = {}

    def fake_plan(hist, **kw):
        captured.update(kw)
        return MusicPlan("afrobeats", 12345, kw.get("forced_mood") or "upbeat", 104,
                         "afrobeats:12345:x:104", "test")

    monkeypatch.setattr(music, "choose_music_plan", fake_plan)
    monkeypatch.setattr(music, "in_music_busy_window", lambda tz="Europe/Berlin": False)
    monkeypatch.setattr(music, "owona_music",
                        lambda c, dest, plan, duration: music.MusicResult(
                            path=dest, source="owona-music", genre=plan.genre, tempo=plan.tempo,
                            mood=plan.mood, seed=plan.seed, variant_id=plan.variant_id))
    c = cfg(tmp_path, TR_MUSIC_HISTORY=str(tmp_path / "hist.json"))
    res = music.make_music(c, tmp_path / "m.wav", 42, job={}, salt="t",
                           brief={"genre": "amapiano", "mood": "warm"})
    assert captured["forced_genre"] == "amapiano" and captured["forced_mood"] == "warm"
    assert res.source == "owona-music" and res.mood == "warm"


def test_make_music_job_hint_beats_brief(tmp_path, monkeypatch):
    captured = {}

    def fake_plan(hist, **kw):
        captured.update(kw)
        return MusicPlan("hiphop", 999, "calm", 92, "hiphop:999:calm:92", "test")

    monkeypatch.setattr(music, "choose_music_plan", fake_plan)
    monkeypatch.setattr(music, "in_music_busy_window", lambda tz="Europe/Berlin": False)
    monkeypatch.setattr(music, "owona_music",
                        lambda c, dest, plan, duration: music.MusicResult(
                            path=dest, source="owona-music", genre=plan.genre, tempo=plan.tempo,
                            mood=plan.mood, seed=plan.seed, variant_id=plan.variant_id))
    c = cfg(tmp_path, TR_MUSIC_HISTORY=str(tmp_path / "hist.json"))
    music.make_music(c, tmp_path / "m.wav", 42, job={"music_mood": "calm", "music_genre": "hiphop"},
                     salt="t", brief={"genre": "amapiano", "mood": "warm"})
    assert captured["forced_genre"] == "hiphop" and captured["forced_mood"] == "calm"


# ------------------------------------------------------------- Media-Tracking

def test_pick_scenes_records_clip_ids(tmp_path, monkeypatch):
    counter = {"n": 0}

    def fake_fetch(q, c, dest, rng, used_path=None):
        counter["n"] += 1
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(b"x" * 6000)
        return {"provider": "pexels_video", "id": str(counter["n"]), "page": ""}

    monkeypatch.setattr(media, "fetch_scene_video", fake_fetch)
    c = cfg(tmp_path, PEXELS_API_KEY="test", TR_SCENES="3")
    sc, rep = media.pick_scenes({"id": "clip-test", "keywords": ["concrete blocks"]},
                                c, tmp_path / "w")
    assert len(sc) == 3 and len(rep["scene_clip"]) == 3
    assert all(x.startswith("pexels_video:") for x in rep["scene_clip"])
    assert len(set(rep["scene_clip"])) == 3


# ------------------------------------------------------- Worker-Integration

pytestmark_smoke = pytest.mark.skipif(not (shutil.which("ffmpeg") and shutil.which("ffprobe")),
                                      reason="ffmpeg required")


@pytestmark_smoke
def test_process_job_writes_direction_log(tmp_path):
    from tenant_reels.worker import process_job

    assets = tmp_path / "assets"
    assets.mkdir(parents=True)
    for i, col in enumerate(("0x335577", "0x775533", "0x557733", "0x553377")):
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-f", "lavfi", "-i",
                        f"color=c={col}:s=1200x1800", "-frames:v", "1", str(assets / f"a{i}.jpg")],
                       check=True, capture_output=True)
    c = Config.from_env({"TENANT_ID": "nhy", "TR_WORK_DIR": str(tmp_path / "work"),
                         "TR_ASSET_DIRS": str(assets), "TR_PUBLIC_DIR": str(tmp_path / "public"),
                         "TR_GENERIC_VOICE_ENGINE": "none"})
    res = process_job(json.loads((FIX / "fr_director_nhy.json").read_text()), c)
    assert res["status"] == "test_rendered", res.get("error")
    d = res["direction"]
    assert d["station"] == "director" and len(d["shotlist"]) >= 3
    assert d["music_brief"] and d["music_result"]["source"] == "synth_fallback"
    log_file = Path(res["video_file"]).parent / "direction_log.json"
    assert log_file.is_file()
    on_disk = json.loads(log_file.read_text())
    assert on_disk["music_result"]["source"] == "synth_fallback"
    # Lokale Assets fuellen 4 Slots, der Rest ist Wiederverwendung - die Regie
    # sagt das ehrlich (kein Stock-Key im Test -> kein Ersatz ladbar).
    rep_check = {x["rule"]: x for x in d["checks"]}["no_clip_repeat"]
    assert rep_check["unavoidable"]
