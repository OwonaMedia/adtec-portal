"""Publish-only pass: an already rendered reel is posted from its stored
file - never re-rendered, never double-posted, never in test mode."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from tenant_reels import worker
from tenant_reels.config import Config
from tenant_reels import publish as pub


def cfg(**kw):
    env = {"TENANT_ID": "adtec", "PORTAL_BASE_URL": "https://adtec.example", "CRON_SECRET": "x"}
    env.update(kw)
    return Config.from_env(env)


NOW = datetime(2026, 12, 14, 10, 30, tzinfo=ZoneInfo("Europe/Berlin"))


def publish_reel(**kw):
    r = {"id": "en-row-1", "lang": "en", "voiceMode": "generic_tts",
         "script": "Building for business. Hotels, guesthouses and offices.",
         "scenes": {"durationMin": 30, "durationMax": 45, "scenes": []},
         "captions": {"facebook": "fb cap", "instagram": "ig cap", "youtube": "yt cap", "tiktok": "tt cap"},
         "authorName": "Etuge Lovert", "blogPath": "/blog/building-for-business?lang=en",
         "leaseUntil": (datetime.now(timezone.utc) + timedelta(minutes=30)).isoformat().replace("+00:00", "Z"),
         "branding": {"wordmark": "BRANDX", "cta": "Read more", "siteUrl": "https://adtec.example", "colors": {}},
         "publishOnly": True,
         "videoUrl": "https://cdn.test/en-row-1.mp4",
         "coverUrl": "https://cdn.test/en-row-1.jpg",
         "durationSeconds": 40,
         "externalIds": {}}
    r.update(kw)
    return r


class Client:
    def __init__(self, claim):
        self._claim = claim
        self.results = []

    def claim(self):
        return self._claim

    def post_result(self, job_id, payload):
        self.results.append((job_id, payload))


def fake_download(url, dest, timeout=0):
    Path(dest).write_bytes(b"video-bytes")
    return 11


def test_publish_only_posts_stored_file_without_render(tmp_path, monkeypatch):
    c = cfg(REELS_TEST_MODE="0", TR_WORK_DIR=str(tmp_path))
    calls = {}

    def fake_publish(cfg_, video, caption, video_url, title, captions=None, topic_terms=None, lang="en",
                     skip_platforms=frozenset()):
        calls["video"] = Path(video)
        calls["skip"] = skip_platforms
        assert Path(video).read_bytes() == b"video-bytes"   # the downloaded stored file, not a render
        assert video_url == "https://cdn.test/en-row-1.mp4"
        return {"platform_ids": {"facebook_id": "fb1", "instagram_id": "ig1"}, "hashtag_lookup": {}}

    def no_render(*a, **k):
        raise AssertionError("publish-only must not render")

    monkeypatch.setattr(worker, "_download", fake_download)
    monkeypatch.setattr(worker.pub, "publish", fake_publish)
    monkeypatch.setattr(worker, "process_job", no_render)
    client = Client({"mode": "live", "reel": publish_reel()})
    res = worker.run_once(c, client, now=NOW)
    assert res["status"] == "posted"
    assert res["platform_ids"] == {"facebook_id": "fb1", "instagram_id": "ig1"}
    assert calls["skip"] == frozenset()
    assert len(client.results) == 1
    payload = client.results[0][1]
    assert payload["status"] == "published"
    assert payload["externalIds"] == {"facebook": "fb1", "instagram": "ig1"}
    assert payload["videoUrl"] == "https://cdn.test/en-row-1.mp4"
    assert payload["durationSeconds"] == 40


def test_publish_only_skips_platforms_with_existing_ids(tmp_path, monkeypatch):
    # Idempotency: a platform that already carries an external id is handed
    # to publish() as skipped, and a run without any new id reports the row
    # back as rendered - it stays eligible, nothing is posted twice.
    c = cfg(REELS_TEST_MODE="0", TR_WORK_DIR=str(tmp_path))
    seen = {}

    def fake_publish(cfg_, video, caption, video_url, title, captions=None, topic_terms=None, lang="en",
                     skip_platforms=frozenset()):
        seen["skip"] = skip_platforms
        return {"platform_ids": {}, "hashtag_lookup": {}}

    monkeypatch.setattr(worker, "_download", fake_download)
    monkeypatch.setattr(worker.pub, "publish", fake_publish)
    reel = publish_reel(externalIds={"facebook": "fb-old", "youtube": "yt-old"})
    client = Client({"mode": "live", "reel": reel})
    res = worker.run_once(c, client, now=NOW)
    assert seen["skip"] == frozenset({"facebook", "youtube"})
    assert res["status"] == "rendered"
    assert res["platform_ids"] == {"facebook_id": "fb-old", "youtube_id": "yt-old"}
    payload = client.results[0][1]
    assert payload["status"] == "rendered"
    assert "externalIds" not in payload


def test_publish_only_never_posts_in_test_mode(tmp_path, monkeypatch):
    # Test-mode guard (a tenant still in test mode): the local test mode wins over a live portal mode - no
    # download, no publish call, no result report (TR_REPORT_IN_TEST_MODE off).
    c = cfg(TR_WORK_DIR=str(tmp_path))  # REELS_TEST_MODE defaults to on

    def boom(*a, **k):
        raise AssertionError("must not be called in test mode")

    monkeypatch.setattr(worker, "_download", boom)
    monkeypatch.setattr(worker.pub, "publish", boom)
    client = Client({"mode": "live", "reel": publish_reel()})
    res = worker.run_once(c, client, now=NOW)
    assert res["status"] == "test_rendered"
    assert res["platform_ids"] == {}
    assert client.results == []


def test_publish_only_download_failure_reports_failed(tmp_path, monkeypatch):
    c = cfg(REELS_TEST_MODE="0", TR_WORK_DIR=str(tmp_path))

    def broken_download(url, dest, timeout=0):
        raise OSError("connection reset")

    def no_publish(*a, **k):
        raise AssertionError("publish must not run without the file")

    monkeypatch.setattr(worker, "_download", broken_download)
    monkeypatch.setattr(worker.pub, "publish", no_publish)
    client = Client({"mode": "live", "reel": publish_reel()})
    res = worker.run_once(c, client, now=NOW)
    assert res["status"] == "failed"
    assert "OSError" in (res.get("error") or "")
    assert client.results[0][1]["status"] == "failed"


def _fake_enrich(cfg_, caption, captions=None, title="", topic_terms=None, lang="en"):
    caps = dict(captions or {})
    for k in ("facebook", "instagram", "youtube", "threads"):
        caps.setdefault(k, caption)
    caps["default"] = caps.get("facebook") or caption
    return caps, {}


def test_publish_skips_only_the_named_channels(tmp_path, monkeypatch):
    # Channel isolation at publish() level: skipping YouTube leaves FB/IG
    # untouched; a Threads failure/skip never masks the other results.
    social = tmp_path / "social"
    social.mkdir()
    (social / "post_reels_fb_ig.py").write_text(
        "import json; print(json.dumps({'status': 'ok', 'facebook_id': 'F1', 'instagram_id': 'I1'}))")
    (social / "post_youtube.py").write_text("print('yt ok')")
    token = tmp_path / "yt.json"
    token.write_text("{}")
    c = cfg(REELS_TEST_MODE="0", TR_WORK_DIR=str(tmp_path), TR_SOCIAL_DIR=str(social),
            FACEBOOK_PAGE_ID="p1", FACEBOOK_PAGE_ACCESS_TOKEN="tok", INSTAGRAM_BUSINESS_ACCOUNT_ID="ig1",
            YT_TOKEN_FILE=str(token))
    monkeypatch.setattr(pub, "enrich_captions", _fake_enrich)
    monkeypatch.setattr(pub, "post_threads", lambda *a, **k: {"status": "skipped", "reason": "no_token"})
    video = tmp_path / "v.mp4"
    video.write_bytes(b"v")

    out = pub.publish(c, video, "cap", "https://v", "Title")
    assert out["platform_ids"] == {"facebook_id": "F1", "instagram_id": "I1"}
    assert "youtube_rc" in out and out["skipped"] == []

    out = pub.publish(c, video, "cap", "https://v", "Title", skip_platforms=frozenset({"youtube"}))
    assert out["platform_ids"] == {"facebook_id": "F1", "instagram_id": "I1"}
    assert "youtube_rc" not in out and out["skipped"] == ["youtube"]

    out = pub.publish(c, video, "cap", "https://v", "Title",
                      skip_platforms=frozenset({"facebook", "youtube", "threads"}))
    assert out["platform_ids"] == {}
    assert "fb_ig_rc" not in out and "youtube_rc" not in out
    assert out["threads"] == {"status": "skipped", "reason": "already_posted"}
    assert out["skipped"] == ["facebook", "threads", "youtube"]


def test_publish_only_test_mode_records_hashtag_provenance(tmp_path):
    # Test-Modus: kein Download, kein Posten - aber der Hashtag-Trockenlauf
    # laeuft und das Ergebnis traegt Quelle + Grund je Plattform. Ohne
    # konfigurierten YOUTUBE_API_KEY ist der ehrliche Befund no_provider.
    c = cfg(TR_WORK_DIR=str(tmp_path))  # REELS_TEST_MODE defaults to on
    client = Client({"mode": "live", "reel": publish_reel()})
    res = worker.run_once(c, client, now=NOW)
    assert res["status"] == "test_rendered"
    info = res["hashtag_lookup"]
    assert set(info) >= {"facebook", "instagram", "youtube", "tiktok", "threads"}
    for plat in ("facebook", "instagram", "youtube"):
        assert info[plat]["source"] == "static"
        assert info[plat]["reason"] == "no_provider"
