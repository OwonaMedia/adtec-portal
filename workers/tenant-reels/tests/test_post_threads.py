"""Threads channel: container flow, skip rules, error isolation.

All HTTP is faked through the opener injection of post_threads - no
network, no real token anywhere in this file.
"""
import json
import urllib.parse
import urllib.request

from tenant_reels import publish as publish_mod
from tenant_reels.config import Config
from tenant_reels.hashtag_lookup import enrich_caption, extract_core_tags
from tenant_reels.post_threads import post_threads

TOKEN = "fake-token-for-tests"
USER_ID = "17841400000000000"
VIDEO_URL = "https://owonamedia.de/covers/tenant-reels/adtec/reels/job1.mp4"
CAPTION = "Strong roofing for Buea homes\n#roofing"


class _Resp:
    def __init__(self, payload):
        self._body = json.dumps(payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return self._body


class FakeThreadsAPI:
    """Answers like graph.threads.net: container create, status poll,
    publish. `statuses` is consumed one per poll; the last one repeats."""

    def __init__(self, statuses=("FINISHED",), error_message=""):
        self.calls = []  # (method, url, {param: [values]})
        self.statuses = list(statuses)
        self.error_message = error_message

    def __call__(self, req, timeout=None):
        body = {}
        if req.data:
            body = urllib.parse.parse_qs(req.data.decode("utf-8"))
        self.calls.append((req.get_method(), req.full_url, body))
        url = req.full_url
        if req.get_method() == "POST" and url.endswith("/threads"):
            return _Resp({"id": "container-1"})
        if req.get_method() == "POST" and "threads_publish" in url:
            return _Resp({"id": "media-9"})
        status = self.statuses.pop(0) if len(self.statuses) > 1 else self.statuses[0]
        payload = {"status": status}
        if status == "ERROR":
            payload["error_message"] = self.error_message
        return _Resp(payload)

    def urls(self):
        return [u for _m, u, _b in self.calls]


def no_sleep(_seconds):
    pass


def test_success_flow_create_poll_publish():
    api = FakeThreadsAPI(statuses=("IN_PROGRESS", "FINISHED"))
    res = post_threads(USER_ID, TOKEN, VIDEO_URL, CAPTION, opener=api, sleep=no_sleep)
    assert res == {"status": "posted", "threads_id": "media-9"}

    create = api.calls[0]
    assert create[0] == "POST" and create[1].endswith(f"/{USER_ID}/threads")
    assert create[2]["media_type"] == ["VIDEO"]
    assert create[2]["video_url"] == [VIDEO_URL]
    assert create[2]["text"] == [CAPTION]
    publish_call = api.calls[-1]
    assert "threads_publish" in publish_call[1]
    assert publish_call[2]["creation_id"] == ["container-1"]
    # The token goes to the API only - never into the result dict.
    assert TOKEN not in json.dumps(res)


def test_container_error_stops_before_publish():
    api = FakeThreadsAPI(statuses=("ERROR",), error_message="video cannot be processed")
    res = post_threads(USER_ID, TOKEN, VIDEO_URL, CAPTION, opener=api, sleep=no_sleep)
    assert res["status"] == "error"
    assert "video cannot be processed" in res["error"]
    assert not any("threads_publish" in u for u in api.urls())


def test_container_timeout_is_an_error_not_a_hang():
    api = FakeThreadsAPI(statuses=("IN_PROGRESS",))
    res = post_threads(USER_ID, TOKEN, VIDEO_URL, CAPTION, opener=api, sleep=no_sleep,
                       poll_interval=0, poll_attempts=3)
    assert res["status"] == "error" and "timeout" in res["error"]


def test_missing_token_or_user_skips_without_any_http():
    def forbidden_opener(req, timeout=None):
        raise AssertionError("HTTP must not be called when Threads is not configured")

    for uid, tok in (("", ""), (USER_ID, ""), ("", TOKEN)):
        res = post_threads(uid, tok, VIDEO_URL, CAPTION, opener=forbidden_opener, sleep=no_sleep)
        assert res == {"status": "skipped", "reason": "threads_not_configured"}
    res = post_threads(USER_ID, TOKEN, "", CAPTION, opener=forbidden_opener, sleep=no_sleep)
    assert res == {"status": "skipped", "reason": "no_video_url"}


def test_http_failure_is_reported_and_token_scrubbed():
    def boom(req, timeout=None):
        raise OSError(f"connection failed for access_token={TOKEN}")

    res = post_threads(USER_ID, TOKEN, VIDEO_URL, CAPTION, opener=boom, sleep=no_sleep)
    assert res["status"] == "error"
    assert TOKEN not in res["error"] and "***" in res["error"]


def test_config_reads_threads_env_and_hides_token():
    c = Config.from_env({"TENANT_ID": "adtec", "THREADS_USER_ID": USER_ID,
                         "THREADS_ACCESS_TOKEN": TOKEN})
    assert c.threads_user_id == USER_ID and c.threads_token == TOKEN
    assert TOKEN not in repr(c)
    c2 = Config.from_env({"TENANT_ID": "nhy"})
    assert c2.threads_user_id == "" and c2.threads_token == ""


def test_threads_caption_keeps_exactly_one_topic_tag():
    # Channel rule: Threads carries exactly 1 hashtag. Through the normal
    # lookup path (a provider delivers candidates) the final set is cut
    # to the channel limit: core tags first, so only the first survives.
    def provider(topic_terms, lang):
        return ["#roofingrepair", "#roofingtips"]

    caption = "Strong roofing for Buea homes\n#roofing #construction #buea"
    new, info = enrich_caption(caption, "threads", ["roofing"],
                               extract_core_tags(caption), [("youtube", provider)], None, None)
    assert info["tags"] == ["#roofing"]
    tag_lines = [ln for ln in new.split("\n") if ln.split() and all(t.startswith("#") for t in ln.split())]
    assert tag_lines == ["#roofing"]


def _live_cfg(tmp_path, **kw):
    env = {"TENANT_ID": "adtec", "REELS_TEST_MODE": "0", "TR_WORK_DIR": str(tmp_path),
           "TR_SOCIAL_DIR": str(tmp_path / "no_poster_scripts")}
    env.update(kw)
    return Config.from_env(env)


def test_publish_reports_threads_as_third_channel(tmp_path, monkeypatch):
    api = FakeThreadsAPI()
    monkeypatch.setattr(publish_mod, "post_threads",
                        lambda uid, tok, url, cap: post_threads(uid, tok, url, cap, opener=api, sleep=no_sleep))
    cfg = _live_cfg(tmp_path, THREADS_USER_ID=USER_ID, THREADS_ACCESS_TOKEN=TOKEN)
    out = publish_mod.publish(cfg, tmp_path / "v.mp4", CAPTION, VIDEO_URL, "Roofing in Buea")
    assert out["threads"] == {"status": "posted", "threads_id": "media-9"}
    assert out["platform_ids"]["threads_id"] == "media-9"


def test_publish_without_threads_config_skips_cleanly(tmp_path):
    cfg = _live_cfg(tmp_path)
    out = publish_mod.publish(cfg, tmp_path / "v.mp4", CAPTION, VIDEO_URL, "Roofing in Buea")
    assert out["threads"] == {"status": "skipped", "reason": "threads_not_configured"}
    assert "threads_id" not in out["platform_ids"]


def test_threads_failure_never_breaks_publish(tmp_path, monkeypatch):
    def exploding(uid, tok, url, cap):
        raise RuntimeError("threads exploded")

    monkeypatch.setattr(publish_mod, "post_threads", exploding)
    cfg = _live_cfg(tmp_path, THREADS_USER_ID=USER_ID, THREADS_ACCESS_TOKEN=TOKEN)
    out = publish_mod.publish(cfg, tmp_path / "v.mp4", CAPTION, VIDEO_URL, "Roofing in Buea")
    assert out["threads"]["status"] == "error"
    assert "threads exploded" in out["threads"]["error"]
    assert "threads_id" not in out["platform_ids"]
    # The rest of the report structure is intact.
    assert "hashtag_lookup" in out and "facebook" in out["hashtag_lookup"]
