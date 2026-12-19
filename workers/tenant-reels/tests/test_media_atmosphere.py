"""Atmosphaeren-Stufe (Firmin 19.12.2026): Ist der thematische Stock-Pool
duenn, fuellen themenfremde, stimmungs passende Clips die restlichen Szenen –
markiert als scene_source="atmospheric" im Report. Themen-Pool voll ->
unveraendertes Verhalten (kein einziger Atmosphaeren-Aufruf).
Kein Netz: video_fn/pexels_fn werden gefakt."""
import random
from pathlib import Path

from tenant_reels import media
from tenant_reels.config import Config


def cfg(tmp_path, **kw):
    env = {"TENANT_ID": "demo", "TR_WORK_DIR": str(tmp_path), "REELS_TEST_MODE": "1",
           "PEXELS_API_KEY": "test-key", "TR_ASSET_DIRS": ""}
    env.update(kw)
    return Config.from_env(env)


def _writer(ok):
    def fn(query, key, dest, rng):
        if ok(query):
            Path(dest).parent.mkdir(parents=True, exist_ok=True)
            Path(dest).write_bytes(b"\x00" * 6000)
            return True
        return False
    return fn


def _no_photo(query, key, dest, rng):
    return False


def test_thematic_empty_atmosphere_fills(tmp_path):
    job = {"id": "atmo-1", "keywords": ["roofing tiles"]}
    video = _writer(lambda q: q in media.ATMOSPHERIC_QUERIES)
    scenes, report = media.pick_scenes(job, cfg(tmp_path), tmp_path / "w",
                                       pexels_fn=_no_photo, video_fn=video)
    assert len(scenes) == 5
    assert report["scene_source"] == ["atmospheric"] * 5
    assert report["atmospheric"] == 5
    assert report["kinds"] == ["video"] * 5


def test_thematic_full_atmosphere_never_called(tmp_path):
    calls = []

    def video(query, key, dest, rng):
        calls.append(query)
        Path(dest).parent.mkdir(parents=True, exist_ok=True)
        Path(dest).write_bytes(b"\x00" * 6000)
        return True

    job = {"id": "atmo-2", "keywords": ["roofing tiles"]}
    scenes, report = media.pick_scenes(job, cfg(tmp_path), tmp_path / "w",
                                       pexels_fn=_no_photo, video_fn=video)
    assert len(scenes) == 5
    assert not [q for q in calls if q in media.ATMOSPHERIC_QUERIES]
    assert report["scene_source"] == ["thematic"] * 5
    assert report["atmospheric"] == 0


def test_mixed_pool_marks_only_atmospheric_scenes(tmp_path):
    state = {"thematic_hits": 0}

    def ok(query):
        if query in media.ATMOSPHERIC_QUERIES:
            return True
        state["thematic_hits"] += 1
        return state["thematic_hits"] <= 2

    job = {"id": "atmo-3", "keywords": ["roofing tiles"]}
    scenes, report = media.pick_scenes(job, cfg(tmp_path), tmp_path / "w",
                                       pexels_fn=_no_photo, video_fn=_writer(ok))
    assert len(scenes) == 5
    assert report["scene_source"][:2] == ["thematic", "thematic"]
    assert report["scene_source"][2:] == ["atmospheric"] * 3
    assert report["atmospheric"] == 3
    assert len(report["scene_source"]) == len(report["kinds"]) == 5
