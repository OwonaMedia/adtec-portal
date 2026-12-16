import io
import json
import random
import urllib.error
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from tenant_reels.config import Config
from tenant_reels.music import MusicResult, in_music_busy_window, make_music, owona_music
from tenant_reels.music_plan import GENRES, choose_music_plan, record_music_plan, tempo_for_genre, variant_id


def cfg(tmp_path, **kw):
    env = {"TENANT_ID": "adtec", "TR_WORK_DIR": str(tmp_path), "REELS_TEST_MODE": "1"}
    env.update(kw)
    return Config.from_env(env)


def test_tempo_bibi_grid():
    assert tempo_for_genre("afrobeats", 40) == 104
    assert tempo_for_genre("afrobeats", 15) == 108
    assert tempo_for_genre("amapiano", 40) == 113
    assert tempo_for_genre("hiphop", 40) == 92


@pytest.mark.parametrize("seed", [6, *range(100, 140)])  # 6 reproduced 4 of 7 before the window fix
def test_rotation_no_repeat_genre_or_variant(tmp_path, seed):
    rng = random.Random(seed)
    hist = tmp_path / "h.json"
    seen_genre = []
    seen_vid = []
    for i in range(9):
        plan = choose_music_plan(hist, duration_s=40, rng=rng)
        if seen_genre:
            assert plan.genre != seen_genre[-1], (i, plan.genre, seen_genre)
        assert plan.variant_id not in seen_vid
        assert plan.genre in GENRES
        assert plan.seed >= 1000
        record_music_plan(hist, plan, extra={"i": i})
        seen_genre.append(plan.genre)
        seen_vid.append(plan.variant_id)
    # with 3 genres, no genre more than twice in any window of 7
    for start in range(0, 3):
        window = seen_genre[start:start + 7]
        if len(window) < 7:
            continue
        from collections import Counter
        c = Counter(window)
        assert max(c.values()) <= 3  # cap loosens only if needed; default target <=2-3


def test_forced_genre_and_mood(tmp_path):
    hist = tmp_path / "h.json"
    p = choose_music_plan(hist, duration_s=40, forced_genre="amapiano", forced_mood="calm")
    assert p.genre == "amapiano" and p.mood == "calm" and p.tempo == 113


def test_busy_windows_mez():
    z = ZoneInfo("Europe/Berlin")
    t = lambda h, m: datetime(2026, 12, 3, h, m, tzinfo=z)
    assert in_music_busy_window(t(7, 15))
    assert in_music_busy_window(t(8, 0))
    assert in_music_busy_window(t(19, 0))
    assert in_music_busy_window(t(20, 0))
    assert not in_music_busy_window(t(10, 30))
    assert not in_music_busy_window(t(12, 0))
    assert not in_music_busy_window(t(18, 0))
    assert not in_music_busy_window(t(12, 40))
    assert not in_music_busy_window(t(21, 30))


class Resp:
    def __init__(self, status, body=b""):
        self.status, self._b = status, body
    def read(self):
        return self._b
    def __enter__(self):
        return self
    def __exit__(self, *a):
        return False


def test_owona_generate_sends_unique_seed_and_genre(tmp_path, monkeypatch):
    posts = []
    wav = b"RIFF" + b"\x00" * 2000

    def urlopen(req, timeout=0):
        url = req.full_url if hasattr(req, "full_url") else req.get_full_url()
        if url.endswith("/reel/audio/generate"):
            posts.append(json.loads(req.data.decode()))
            return Resp(200, json.dumps({"job_id": "abc123", "status": "done"}).encode())
        if url.endswith("/download"):
            return Resp(200, wav)
        raise AssertionError(url)

    monkeypatch.setattr("tenant_reels.music.urllib.request.urlopen", urlopen)
    c = cfg(tmp_path, MCP_API_TOKEN="tok", TR_ALLOW_SYNTH_MUSIC="0", TR_MUSIC_IGNORE_BUSY="1")
    dest = tmp_path / "m.wav"
    res = make_music(c, dest, 40, job={"id": "j1", "music_genre": "amapiano", "music_mood": "warm"})
    assert res.source == "owona-music" and dest.is_file()
    assert posts and posts[0]["genre"] == "amapiano" and posts[0]["mood"] == "warm"
    assert posts[0]["purpose"] == "social" and posts[0]["voice_over"] is False
    assert "seed" in posts[0] and posts[0]["seed"] >= 1000
    assert posts[0]["tempo"] == 113
    assert res.job_id == "abc123"


def test_missing_token_falls_back_in_test_mode(tmp_path, monkeypatch):
    def boom(*a, **k):
        raise AssertionError("should not call owona without a token")
    monkeypatch.setattr("tenant_reels.music.urllib.request.urlopen", boom)
    c = cfg(tmp_path)  # test mode, empty token
    dest = tmp_path / "m.wav"
    res = make_music(c, dest, 8)
    assert res.source == "synth_fallback" and dest.is_file()
    assert "MCP_API_TOKEN" in (res.error or "")


def test_auth_error_falls_back_in_test_mode(tmp_path, monkeypatch):
    def urlopen(req, timeout=0):
        raise urllib.error.HTTPError(req.get_full_url(), 401, "unauthorized", {}, io.BytesIO(b""))
    monkeypatch.setattr("tenant_reels.music.urllib.request.urlopen", urlopen)
    c = cfg(tmp_path, MCP_API_TOKEN="tok")
    res = make_music(c, tmp_path / "m.wav", 8, job={"music_genre": "hiphop"})
    assert res.source == "synth_fallback" and "401" in (res.error or "")
