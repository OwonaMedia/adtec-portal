"""Pixabay-Videos als zweiter Stock-Pool fuer die Mandanten (Firmin 19.12.2026).

Regeln:
  * Pexels zuerst, Pixabay fuellt auf (fetch_scene_video) – gleiche Stufen
    (thematisch -> atmosphaerisch) wie bei Pexels.
  * Ohne PIXABAY_API_KEY laeuft alles wie bisher nur mit Pexels (fail-open);
    Pixabay-Fehler enden als None, nie als Ausnahme.
  * Used-Buchfuehrung anbieteruebergreifend in cfg.work_dir/.stock_used.json
    (UID "<provider>:<id>"), unverbrauchte zuerst, dann Used-Rotation.
  * Anbieter je Szene im Report sichtbar (scene_provider + pixabay-Zaehler).
Kein echtes Netz: urlopen bzw. die Anbieter-Funktionen werden gefakt.
"""
import json
import random
from pathlib import Path

from tenant_reels import media
from tenant_reels.config import Config


def cfg(tmp_path, **kw):
    env = {"TENANT_ID": "demo", "TR_WORK_DIR": str(tmp_path), "REELS_TEST_MODE": "1",
           "PEXELS_API_KEY": "test-pex", "PIXABAY_API_KEY": "test-pb", "TR_ASSET_DIRS": ""}
    env.update(kw)
    return Config.from_env(env)


def _no_photo(query, key, dest, rng):
    return False


class _Resp:
    def __init__(self, data=b"", headers=None):
        self._data = data
        self.headers = headers or {}

    def read(self):
        return self._data

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _pb_payload(ids=(4711,)):
    hits = []
    for i in ids:
        hits.append({"id": i, "duration": 10, "pageURL": f"https://pixabay.com/videos/clip-{i}/",
                     "tags": "construction, site", "user": "Pix User",
                     "videos": {"large": {"url": f"https://cdn.pixabay.com/v/{i}.mp4",
                                          "width": 1080, "height": 1920, "size": 9_000_000},
                                "medium": {"url": f"https://cdn.pixabay.com/v/{i}-m.mp4",
                                           "width": 720, "height": 1280, "size": 4_000_000}}})
    return json.dumps({"hits": hits}).encode()


def _fake_urlopen(payload):
    def fake(req, timeout=None):
        url = req.full_url if hasattr(req, "full_url") else str(req)
        if getattr(req, "get_method", lambda: "GET")() == "HEAD":
            raise OSError("no head in fake")
        if "pixabay.com/api/videos" in url:
            return _Resp(payload)
        if "cdn.pixabay.com" in url:
            return _Resp(b"v" * 6000)
        raise OSError(f"unexpected url {url[:60]}")
    return fake


def test_config_reads_pixabay_key(tmp_path):
    assert cfg(tmp_path).pixabay_key == "test-pb"
    assert cfg(tmp_path, PIXABAY_API_KEY="").pixabay_key == ""


def test_pixabay_candidates_filter(tmp_path):
    hits = [
        {"id": 1, "duration": 10, "pageURL": "https://pixabay.com/videos/a-1/", "tags": "x",
         "videos": {"large": {"url": "https://cdn/1.mp4", "width": 1080, "height": 1920, "size": 9_000_000}}},
        {"id": 2, "duration": 10, "pageURL": "https://pixabay.com/videos/b-2/", "tags": "x",
         "videos": {"large": {"url": "https://cdn/2.mp4", "width": 1080, "height": 1920, "size": 90_000_000}}},
        {"id": 3, "duration": 10, "pageURL": "https://pixabay.com/videos/c-3/", "tags": "x",
         "videos": {"large": {"url": "https://cdn/3.mp4", "width": 1920, "height": 1080, "size": 5_000_000}}},
        {"id": 4, "duration": 2, "pageURL": "https://pixabay.com/videos/d-4/", "tags": "x",
         "videos": {"large": {"url": "https://cdn/4.mp4", "width": 1080, "height": 1920, "size": 5_000_000}}},
    ]
    cands = media._pixabay_video_candidates(hits)
    assert [c["id"] for c in cands] == ["1"]
    assert cands[0]["provider"] == "pixabay_video"


def test_pixabay_video_downloads_and_records_used(tmp_path, monkeypatch):
    monkeypatch.setattr(media.urllib.request, "urlopen", _fake_urlopen(_pb_payload()))
    used = tmp_path / ".stock_used.json"
    dest = tmp_path / "s.mp4"
    meta = media.pixabay_video("construction", "k", dest, random.Random(1), used_path=used)
    assert meta and meta["provider"] == "pixabay_video" and meta["id"] == "4711"
    assert dest.stat().st_size == 6000
    assert media.load_used_ids(used) == ["pixabay_video:4711"]


def test_pixabay_video_fail_open_on_error(tmp_path, monkeypatch):
    def boom(req, timeout=None):
        raise OSError("netz aus")
    monkeypatch.setattr(media.urllib.request, "urlopen", boom)
    assert media.pixabay_video("x", "k", tmp_path / "s.mp4", random.Random(1)) is None


def test_pixabay_rotation_oldest_first(tmp_path, monkeypatch):
    monkeypatch.setattr(media.urllib.request, "urlopen", _fake_urlopen(_pb_payload(ids=(11, 12))))
    used = tmp_path / ".stock_used.json"
    used.write_text(json.dumps({"version": 1, "ids": ["pixabay_video:11", "pixabay_video:12"]}),
                    encoding="utf-8")
    meta = media.pixabay_video("construction", "k", tmp_path / "s.mp4", random.Random(1), used_path=used)
    assert meta and meta["id"] == "11" and meta.get("reused") is True
    assert media.load_used_ids(used) == ["pixabay_video:12", "pixabay_video:11"]


def test_fetch_scene_video_pixabay_only_without_pexels_key(tmp_path, monkeypatch):
    c = cfg(tmp_path, PEXELS_API_KEY="")
    monkeypatch.setattr(media.urllib.request, "urlopen", _fake_urlopen(_pb_payload()))
    meta = media.fetch_scene_video("construction", c, tmp_path / "s.mp4", random.Random(1))
    assert meta and meta["provider"] == "pixabay_video"


def test_fetch_scene_video_no_pixabay_key_never_calls_pixabay(tmp_path, monkeypatch):
    c = cfg(tmp_path, PIXABAY_API_KEY="")
    monkeypatch.setattr(media, "_pexels_video_meta", lambda *a, **k: None)

    def forbidden(*a, **k):
        raise AssertionError("Pixabay ohne Key aufgerufen")
    monkeypatch.setattr(media, "pixabay_video", forbidden)
    assert media.fetch_scene_video("x", c, tmp_path / "s.mp4", random.Random(1)) is None


def test_pick_scenes_fills_via_pixabay(tmp_path, monkeypatch):
    monkeypatch.setattr(media, "_pexels_video_meta", lambda *a, **k: None)

    def fake_pb(query, key, dest, rng, used_path=None):
        Path(dest).parent.mkdir(parents=True, exist_ok=True)
        Path(dest).write_bytes(b"\x00" * 6000)
        return {"provider": "pixabay_video", "id": "4711", "page": "https://pixabay.com/videos/x/"}
    monkeypatch.setattr(media, "pixabay_video", fake_pb)
    job = {"id": "pb-1", "keywords": ["roofing tiles"]}
    scenes, report = media.pick_scenes(job, cfg(tmp_path), tmp_path / "w", pexels_fn=_no_photo)
    assert len(scenes) == 5
    assert report["scene_provider"] == ["pixabay_video"] * 5
    assert report["pixabay"] == 5
    assert report["scene_source"] == ["thematic"] * 5
    assert report["kinds"] == ["video"] * 5
