"""Contract tests against docs/REELS.md using a local mock portal server (real HTTP)."""
import json
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from zoneinfo import ZoneInfo

import pytest
from tenant_reels import worker
from tenant_reels.config import Config
from tenant_reels.portal_client import PortalClient, PortalError
from tenant_reels.voice_policy import decide_voice

SECRET = "test-secret"
DAY = datetime(2026, 12, 3, 8, 0, tzinfo=ZoneInfo("Europe/Berlin"))


def reel(**kw):
    r = {"id": "11111111-1111-1111-1111-111111111111", "lang": "en", "voiceMode": "generic_tts",
         "script": "Is your block strong enough? Check the rating. Built for Cameroon.",
         "scenes": {"durationMin": 30, "durationMax": 45, "maxAiStills": 1, "scenes": ["concrete blocks", {"query": "construction site"}]},
         "captions": {"facebook": "fb https://x.test/b", "instagram": "ig Link in bio", "youtube": "yt #shorts", "tiktok": "tt Link in bio"},
         "authorName": "Etuge Lovert", "blogPath": "/blog/x?lang=en",
         "leaseUntil": (datetime.now(timezone.utc) + timedelta(minutes=30)).isoformat().replace("+00:00", "Z"),
         "branding": {"wordmark": "BRANDX", "cta": "Read more", "siteUrl": "https://adtec.example", "colors": {}}}
    r.update(kw)
    return r


class Portal:
    def __init__(self, response=(200, None)):
        self.response, self.calls = response, []
        self.post_status = 200
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def _auth(self):
                if outer.response == "503":
                    self.send_response(503); self.end_headers(); self.wfile.write(b"unavailable"); return False
                if self.headers.get("Authorization") != f"Bearer {SECRET}":
                    self.send_response(401); self.end_headers(); self.wfile.write(b"unauthorized"); return False
                return True
            def do_GET(self):
                if not self._auth(): return
                outer.calls.append(("GET", self.path, None))
                code, body = outer.response
                self.send_response(code); self.send_header("Content-Type", "application/json"); self.end_headers()
                if body is not None: self.wfile.write(json.dumps(body).encode())
            def do_POST(self):
                if not self._auth(): return
                n = int(self.headers.get("Content-Length", 0))
                outer.calls.append(("POST", self.path, json.loads(self.rfile.read(n))))
                self.send_response(outer.post_status); self.end_headers(); self.wfile.write(b'{"ok":true}')
        self.srv = HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.srv.server_port}"

    def close(self): self.srv.shutdown()


@pytest.fixture
def mk(tmp_path):
    made = []
    def f(response, secret=SECRET, **env):
        p = Portal(response); made.append(p)
        cfg = Config.from_env({"TENANT_ID": "adtec", "PORTAL_BASE_URL": p.url, "CRON_SECRET": secret,
                               "TR_WORK_DIR": str(tmp_path / "w"), "TR_PUBLIC_DIR": str(tmp_path / "pub"), **env})
        return p, cfg, PortalClient(cfg, sleep=lambda s: None)
    yield f
    for p in made: p.close()


def test_503_and_401(mk):
    p, cfg, c = mk("503")
    with pytest.raises(PortalError): c.claim()
    p, cfg, c = mk((200, {}), secret="wrong")
    with pytest.raises(PortalError): c.claim()


def test_disabled_does_nothing(mk):
    p, cfg, c = mk((200, {"ok": True, "mode": "disabled", "reel": reel()}))
    r = worker.run_once(cfg, c, now=DAY)
    assert r["status"] == "idle" and [x[0] for x in p.calls] == ["GET"]


def test_no_reel_and_204_404(mk):
    p, cfg, c = mk((200, {"ok": True, "mode": "test", "reel": None}))
    assert worker.run_once(cfg, c, now=DAY)["status"] == "idle"
    p, cfg, c = mk((204, None))
    assert worker.run_once(cfg, c, now=DAY)["status"] == "idle"
    p, cfg, c = mk((404, None))
    assert worker.run_once(cfg, c, now=DAY)["status"] == "idle"


def test_quiet_window_does_not_call(mk):
    p, cfg, c = mk((200, {"mode": "test", "reel": reel()}))
    assert worker.run_once(cfg, c, now=datetime(2026, 12, 3, 2, 0, tzinfo=ZoneInfo("Europe/Berlin")))["status"] == "skipped"
    assert p.calls == []


def test_normalize_maps_contract_fields(mk):
    _, cfg, _ = mk((200, {}))
    j = worker.normalize_reel(reel(), cfg)
    assert j["author"] == "Etuge Lovert" and j["lang"] == "en" and j["keywords"] == ["concrete blocks", "construction site"]
    assert j["hook"] == "Is your block strong enough?" and j["caption"].startswith("fb ")
    assert cfg.brand_name == "BRANDX" and cfg.site_url == "adtec.example"


@pytest.mark.parametrize("author,lang,hint,expected", [
    ("Salomon Owona", "en", "clone_salomon", "generic_ai"),     # kein Klon mehr (11.12.2026): Hinweis wird ignoriert
    ("Salomon Owona", "en", "generic_tts", "generic_ai"),
    ("Salomon Owona", "fr", "clone_salomon", "generic_ai"),
    ("Etuge Lovert", "en", "clone_salomon", "generic_ai"),
    ("Ronald Akwo Ghong", "fr", "clone_salomon", "generic_ai"),
    ("Ronald Akwo Ghong", "en", "clone_salomon", "generic_ai"),
    ("", "en", "clone_salomon", "generic_ai"),
])
def test_portal_voice_mode_is_only_a_hint(mk, author, lang, hint, expected):
    _, cfg, _ = mk((200, {}))
    j = worker.normalize_reel(reel(authorName=author, lang=lang, voiceMode=hint), cfg)
    assert decide_voice(j["author"], j["lang"]).mode == expected


def test_lease_already_expired_at_claim_reports_failed_and_does_not_render(mk, monkeypatch):
    # Toter Claim: Die Lease ist schon bei Ankunft der Claim-Antwort abgelaufen
    # (z. B. Uhren-Versatz). Nur dieser Fall stoppt weiter vor dem Render.
    old = (datetime.now(timezone.utc) - timedelta(seconds=30)).isoformat().replace("+00:00", "Z")
    p, cfg, c = mk((200, {"mode": "test", "reel": reel(leaseUntil=old)}))
    monkeypatch.setattr(worker, "process_job", lambda *a, **k: pytest.fail("must not render"))
    r = worker.run_once(cfg, c, now=DAY)
    assert r["status"] == "failed"
    post = [x for x in p.calls if x[0] == "POST"][0]
    assert post[2]["status"] == "failed" and "LEASE" in post[2]["error"]


def test_short_lease_at_start_still_renders(mk, monkeypatch):
    # Knappe, aber lebende Lease zu Render-Beginn ist kein Stoppgrund mehr:
    # Ueber die Annahme entscheidet das Portal per Claim-Epoche, nicht die Uhr.
    soon = (datetime.now(timezone.utc) + timedelta(seconds=30)).isoformat().replace("+00:00", "Z")
    monkeypatch.setattr(worker, "process_job", lambda job, cfg, **k: {
        "id": job["id"], "status": "test_rendered", "duration": 36.2,
        "video_url": "https://v.test/a.mp4", "cover_url": "", "platform_ids": {}})
    p, cfg, c = mk((200, {"mode": "test", "reel": reel(leaseUntil=soon)}))
    r = worker.run_once(cfg, c, now=DAY)
    assert r["status"] == "test_rendered"


def test_lease_expires_during_render_reports_result_with_claim_epoch(mk, monkeypatch):
    # Fall vom 25.12.2026 (NHY 21:00): Die Lease laeuft WAEHREND des Renders ab,
    # aber niemand claimt den Job neu. Der Worker meldet sein echtes Ergebnis
    # samt Claim-Epoche (claimedAt); das Portal nimmt es an (Epochen-Test dort).
    def fake(job, cfg, **k):
        job["lease_until"] = (datetime.now(timezone.utc) - timedelta(minutes=3)).isoformat().replace("+00:00", "Z")
        return {"id": job["id"], "status": "test_rendered", "duration": 36.2,
                "video_url": "https://v.test/a.mp4", "cover_url": "https://v.test/a.jpg", "platform_ids": {}}
    monkeypatch.setattr(worker, "process_job", fake)
    p, cfg, c = mk((200, {"mode": "test", "reel": reel(claimedAt="2026-12-25T20:00:06.000Z")}),
                   TR_REPORT_IN_TEST_MODE="1")
    r = worker.run_once(cfg, c, now=DAY)
    assert r["status"] == "test_rendered"
    post = [x for x in p.calls if x[0] == "POST"][0]
    assert post[2]["status"] == "rendered"
    assert post[2]["claimedAt"] == "2026-12-25T20:00:06.000Z"


def test_portal_409_stale_claim_marks_lease_expired_locally(mk, monkeypatch):
    # Echter Re-Claim: Das Portal lehnt die Meldung mit 409 ab (Epoche
    # gewechselt). Der Worker fuehrt den Lauf lokal als Lease-Verlust und
    # schreibt nichts weiter ans Portal (genau ein POST-Versuch).
    monkeypatch.setattr(worker, "process_job", lambda job, cfg, **k: {
        "id": job["id"], "status": "test_rendered", "duration": 36.2,
        "video_url": "https://v.test/a.mp4", "cover_url": "", "platform_ids": {}})
    p, cfg, c = mk((200, {"mode": "test", "reel": reel(claimedAt="2026-12-25T20:00:06.000Z")}),
                   TR_REPORT_IN_TEST_MODE="1")
    p.post_status = 409
    r = worker.run_once(cfg, c, now=DAY)
    assert r["status"] == "failed" and "LEASE_EXPIRED" in r["error"]
    assert len([x for x in p.calls if x[0] == "POST"]) == 1


def test_test_mode_renders_but_never_posts(mk, monkeypatch):
    seen = {}
    def fake(job, cfg, **k):
        seen["test_mode"], seen["public"] = cfg.test_mode, k.get("public_copy")
        return {"id": job["id"], "status": "test_rendered", "duration": 36.2, "video_url": "", "cover_url": "", "platform_ids": {"facebook_id": "1"}}
    monkeypatch.setattr(worker, "process_job", fake)
    # portal says live, local test mode (default) wins
    p, cfg, c = mk((200, {"mode": "live", "reel": reel()}))
    r = worker.run_once(cfg, c, now=DAY)
    assert seen == {"test_mode": True, "public": False}
    assert [x[0] for x in p.calls] == ["GET"]          # nothing reported unless TR_REPORT_IN_TEST_MODE=1


def test_report_in_test_mode_posts_rendered_without_external_ids(mk, monkeypatch):
    monkeypatch.setattr(worker, "process_job", lambda job, cfg, **k: {
        "id": job["id"], "status": "test_rendered", "duration": 36.2, "video_url": "https://v.test/a.mp4",
        "cover_url": "https://v.test/a.jpg", "platform_ids": {"facebook_id": "1"}})
    p, cfg, c = mk((200, {"mode": "test", "reel": reel()}), TR_REPORT_IN_TEST_MODE="1")
    worker.run_once(cfg, c, now=DAY)
    post = [x for x in p.calls if x[0] == "POST"][0]
    assert post[1] == "/api/reels/11111111-1111-1111-1111-111111111111/result"
    assert post[2] == {"status": "rendered", "videoUrl": "https://v.test/a.mp4", "coverUrl": "https://v.test/a.jpg", "durationSeconds": 36}


def test_failed_render_is_reported_even_in_test_mode(mk, monkeypatch):
    monkeypatch.setattr(worker, "process_job", lambda job, cfg, **k: {"id": job["id"], "status": "failed", "error": "RenderError: boom"})
    p, cfg, c = mk((200, {"mode": "test", "reel": reel()}))
    worker.run_once(cfg, c, now=DAY)
    post = [x for x in p.calls if x[0] == "POST"][0]
    assert post[2] == {"status": "failed", "error": "RenderError: boom"}


def test_live_requires_both_switches(mk, monkeypatch):
    seen = {}
    def fake(job, cfg, **k):
        seen["test_mode"] = cfg.test_mode
        return {"id": job["id"], "status": "posted", "duration": 40, "video_url": "https://v.test/a.mp4",
                "cover_url": "https://v.test/a.jpg", "platform_ids": {"youtube_id": "abc", "foo_id": "x"}}
    monkeypatch.setattr(worker, "process_job", fake)
    p, cfg, c = mk((200, {"mode": "live", "reel": reel()}), REELS_TEST_MODE="0")
    worker.run_once(cfg, c, now=DAY)
    assert seen["test_mode"] is False
    post = [x for x in p.calls if x[0] == "POST"][0][2]
    assert post["status"] == "published" and post["externalIds"] == {"youtube": "abc"}
    p, cfg, c = mk((200, {"mode": "test", "reel": reel()}), REELS_TEST_MODE="0")   # portal test mode beats local live
    worker.run_once(cfg, c, now=DAY)
    assert seen["test_mode"] is True
