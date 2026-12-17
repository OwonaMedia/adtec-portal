"""Motion (agent-hub #4): Pexels-Video-Pfad, Rendition-Ranking, HEAD-Skip,
pick_scenes-Reihenfolge (Video zuerst, Foto-Fallback) und Motion-Daueranteil.
Kein Netz: alle HTTP-Antworten werden gefakt, kein echter Key."""
import io
import json
import random
from pathlib import Path

from tenant_reels import media
from tenant_reels.config import Config
from tenant_reels.worker import motion_report


def cfg(tmp_path, **kw):
    env = {"TENANT_ID": "adtec", "TR_WORK_DIR": str(tmp_path), "REELS_TEST_MODE": "1"}
    env.update(kw)
    return Config.from_env(env)


def _file(w, h, fps, link):
    return {"link": link, "file_type": "video/mp4", "width": w, "height": h, "fps": fps}


# (a) Rendition-Ranking: <=30 fps vor 60 fps, >=1080 vor 720
def test_ranking_prefers_le30fps_and_ge1080():
    files = [_file(720, 1280, 25, "v720"), _file(1080, 1920, 60, "v1080-60"),
             _file(720, 1280, 60, "v720-60"), _file(1080, 1920, 25, "v1080-25")]
    ranked = sorted(files, key=media._video_rank)
    assert [f["link"] for f in ranked] == ["v1080-25", "v720", "v1080-60", "v720-60"]


def test_ranked_candidates_filter_and_order():
    videos = [{"id": 1, "duration": 10, "video_files": [_file(720, 1280, 60, "a60"), _file(1080, 1920, 25, "a25")]},
              {"id": 2, "duration": 2, "video_files": [_file(1080, 1920, 25, "short")]},          # <4 s: raus
              {"id": 3, "duration": 9, "video_files": [_file(1920, 1080, 25, "landscape")]},       # kein Hochformat: raus
              {"id": 4, "duration": 9, "video_files": [_file(540, 960, 25, "small")]}]             # <720 px: raus
    assert media.ranked_video_candidates(videos) == ["a25", "a60"]


class _Resp:
    def __init__(self, body=b"", headers=None):
        self._b = body
        self.headers = headers or {}

    def read(self):
        return self._b

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


# (b) HEAD-Skip bei >60 MB + Fallback auf Alternative
def test_head_skip_over_60mb_falls_back(monkeypatch, tmp_path):
    payload = {"videos": [{"id": 7, "duration": 12, "video_files": [
        _file(1080, 1920, 25, "https://cdn.example/big.mp4"),
        _file(720, 1280, 25, "https://cdn.example/small.mp4")]}]}
    clip = b"\x00" * 6000

    def urlopen(req, timeout=0):
        url = req.full_url if hasattr(req, "full_url") else str(req)
        method = req.get_method() if hasattr(req, "get_method") else "GET"
        if "api.pexels.com" in url:
            return _Resp(json.dumps(payload).encode())
        if method == "HEAD":
            size = 79_000_000 if "big" in url else 1_000_000
            return _Resp(b"", {"Content-Length": str(size)})
        if "big" in url:
            raise AssertionError("zu grosse Datei darf nicht heruntergeladen werden")
        return _Resp(clip)

    monkeypatch.setattr("tenant_reels.media.urllib.request.urlopen", urlopen)
    dest = tmp_path / "clip.mp4"
    assert media.pexels_video("construction", "fake-key", dest, random.Random(1)) is True
    assert dest.read_bytes() == clip


def test_pexels_video_no_hits_logs_and_false(monkeypatch, tmp_path, capsys):
    def urlopen(req, timeout=0):
        return _Resp(json.dumps({"videos": []}).encode())
    monkeypatch.setattr("tenant_reels.media.urllib.request.urlopen", urlopen)
    assert media.pexels_video("x", "fake-key", tmp_path / "c.mp4", random.Random(1)) is False
    assert "keine Treffer" in capsys.readouterr().out


# (c) pick_scenes: Video zuerst, bei Fehlschlag Foto-Fallback
def _photo_ok(query, key, dest, rng):
    Path(dest).write_bytes(b"\xff\xd8" + b"\x00" * 6000)
    return True


def _video_ok(query, key, dest, rng):
    Path(dest).write_bytes(b"\x00" * 6000)
    return True


def _video_fail(query, key, dest, rng):
    return False


def test_pick_scenes_video_first(tmp_path):
    c = cfg(tmp_path, PEXELS_API_KEY="fake-key")
    scenes, rep = media.pick_scenes({"id": "j1"}, c, tmp_path / "s",
                                    pexels_fn=_photo_ok, video_fn=_video_ok, flux_fn=lambda *a: False)
    assert rep["video"] == len(scenes) == c.scenes
    assert rep["kinds"] == ["video"] * c.scenes
    assert all(s.suffix == ".mp4" for s in scenes)


def test_pick_scenes_video_fail_falls_back_to_photo(tmp_path):
    c = cfg(tmp_path, PEXELS_API_KEY="fake-key")
    scenes, rep = media.pick_scenes({"id": "j2"}, c, tmp_path / "s",
                                    pexels_fn=_photo_ok, video_fn=_video_fail, flux_fn=lambda *a: False)
    assert rep["video"] == 0 and rep["stock"] > 0
    assert rep["kinds"] == ["photo"] * len(scenes)


def test_pick_scenes_local_video_counts_as_video(tmp_path):
    assets = tmp_path / "assets"
    assets.mkdir()
    for i in range(3):
        (assets / f"a{i}.mp4").write_bytes(b"\x00" * 100)
    c = cfg(tmp_path, TR_ASSET_DIRS=str(assets))
    scenes, rep = media.pick_scenes({"id": "j3"}, c, tmp_path / "s",
                                    pexels_fn=_photo_ok, video_fn=_video_ok, flux_fn=lambda *a: False)
    assert rep["kinds"][:3] == ["video"] * 3 and rep["video"] >= 3


# (d) Motion-Daueranteil: kinds x durations
def test_motion_report_duration_share():
    m = motion_report([8.0, 8.0, 8.0, 8.0, 8.0], ["video", "video", "video", "video", "photo"])
    assert m == {"target": 0.9, "video_scenes": 4, "scenes": 5, "duration_share": 0.8, "ok": False}
    m2 = motion_report([10.0, 5.0], ["video", "photo"])
    assert m2["duration_share"] == round(10.0 / 15.0, 4) and m2["ok"] is False
    m3 = motion_report([9.0, 1.0], ["video", "photo"])
    assert m3["duration_share"] == 0.9 and m3["ok"] is True
    m4 = motion_report([], [])
    assert m4["duration_share"] == 0.0 and m4["ok"] is False


def test_pexels_video_varies_clip_between_jobs(monkeypatch, tmp_path):
    payload = {"videos": [{"id": i, "duration": 9, "video_files": [_file(1080, 1920, 25, f"https://cdn.example/{i}.mp4")]}
                          for i in range(1, 11)]}

    def urlopen(req, timeout=0):
        url = req.full_url
        if "api.pexels.com" in url:
            return _Resp(json.dumps(payload).encode())
        return _Resp(url.encode().ljust(6000, b"."), {"Content-Length": "6000"})

    monkeypatch.setattr("tenant_reels.media.urllib.request.urlopen", urlopen)
    picked = set()
    for seed in range(8):
        dest = tmp_path / f"{seed}.mp4"
        assert media.pexels_video("construction", "fake-key", dest, random.Random(seed))
        picked.add(dest.read_bytes())
    assert len(picked) > 1
