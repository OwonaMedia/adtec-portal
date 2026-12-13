import io
import json
import urllib.error
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from tenant_reels import voices
from tenant_reels.config import Config
from tenant_reels.portal_client import PortalClient, PortalError
from tenant_reels.publish import PublishBlocked, publish
from tenant_reels.quiet import in_quiet_window
from tenant_reels.voice_policy import decide_voice
from tenant_reels.worker import run_once, safe_id


def cfg(**kw):
    env = {"TENANT_ID": "adtec", "PORTAL_BASE_URL": "https://adtec.example", "CRON_SECRET": "x"}
    env.update(kw)
    return Config.from_env(env)


def test_test_mode_default_and_explicit_off():
    assert cfg().test_mode is True
    assert cfg(REELS_TEST_MODE="").test_mode is True
    assert cfg(REELS_TEST_MODE="0").test_mode is False


def test_reel_length_and_ai_cap_clamped():
    c = cfg(TR_REEL_SECONDS="120", TR_AI_MAX="9")
    assert c.reel_seconds == 45 and c.ai_max == 1
    assert cfg(TR_REEL_SECONDS="5").reel_seconds == 30


def test_secrets_not_in_repr():
    assert "supersecret" not in repr(cfg(CRON_SECRET="supersecret"))


def test_publish_blocked_in_test_mode(tmp_path):
    with pytest.raises(PublishBlocked):
        publish(cfg(), tmp_path / "v.mp4", "c", "u", "t")


def test_no_clone_path_anymore(tmp_path):
    # Der Klon-Modus ist am 11.12.2026 entfernt: Es gibt keine _clone-Funktion
    # mehr, und synthesize() ruft keinen NDASI-Code mehr auf. Auch Salomon
    # Owona auf Englisch bekommt nur eine generische KI-Stimme.
    assert not hasattr(voices, "_clone")
    assert decide_voice("Salomon Owona", "en").mode == "generic_ai"
    got, why = voices.synthesize(cfg(TR_GENERIC_VOICE_ENGINE="none"), decide_voice("Salomon Owona", "en"), "Salomon Owona", "hello", tmp_path / "v.wav")
    assert got is None and why.startswith("no_generic_engine")


def test_quiet_window():
    z = ZoneInfo("Europe/Berlin")
    t = lambda h, m: datetime(2026, 12, 3, h, m, tzinfo=z)  # noqa: E731
    assert in_quiet_window(t(0, 30)) and in_quiet_window(t(6, 59)) and in_quiet_window(t(3, 0))
    assert not in_quiet_window(t(0, 29)) and not in_quiet_window(t(7, 0)) and not in_quiet_window(t(7, 15)) and not in_quiet_window(t(19, 0))


class Resp:
    def __init__(self, status, body=b""):
        self.status, self._b = status, body
    def read(self): return self._b
    def __enter__(self): return self
    def __exit__(self, *a): return False


def http_err(code):
    return urllib.error.HTTPError("u", code, "m", {}, io.BytesIO(b""))


def client(responses):
    seq = list(responses)
    def opener(req, timeout=0):
        r = seq.pop(0)
        if isinstance(r, Exception):
            raise r
        return r
    return PortalClient(cfg(), opener=opener, sleep=lambda s: None)


def test_next_job_none_on_204_404_empty():
    assert client([Resp(204)]).next_job() is None
    assert client([http_err(404)]).next_job() is None
    assert client([http_err(204)]).next_job() is None
    assert client([Resp(200, b"")]).next_job() is None
    assert client([Resp(200, b"{}")]).next_job() is None
    assert client([Resp(200, b'{"job": null}')]).next_job() is None


def test_next_job_parses_and_unwraps():
    d = client([Resp(200, b'{"ok":true,"mode":"live","reel":{"id":"a1"}}')]).claim()
    assert d["mode"] == "live" and d["reel"]["id"] == "a1"
    assert client([Resp(200, b'{"ok":true,"mode":"disabled","reel":{"id":"a2"}}')]).claim()["reel"] is None


def test_retry_on_5xx_then_ok_and_auth_error():
    assert client([http_err(502), Resp(200, b'{"mode":"test","reel":{"id":"z"}}')]).next_job()["id"] == "z"
    with pytest.raises(PortalError):
        client([http_err(401)]).next_job()
    with pytest.raises(PortalError):
        client([http_err(500)] * 3).next_job()
    with pytest.raises(PortalError):
        client([urllib.error.URLError("x")] * 3).next_job()


def test_unconfigured_portal_raises():
    with pytest.raises(PortalError):
        PortalClient(Config.from_env({"TENANT_ID": "nhy"})).next_job()


def test_bearer_header_sent():
    seen = {}
    def opener(req, timeout=0):
        seen["h"] = dict(req.header_items())
        return Resp(204)
    PortalClient(cfg(CRON_SECRET="abc"), opener=opener).next_job()
    assert seen["h"]["Authorization"] == "Bearer abc"


def test_safe_id_blocks_path_tricks():
    assert "/" not in safe_id("../../etc/passwd") and ".." not in safe_id("../../x")


def test_run_once_quiet_skips_without_calling_portal():
    z = ZoneInfo("Europe/Berlin")
    class Boom:
        def next_job(self): raise AssertionError("must not be called")
    r = run_once(cfg(), Boom(), now=datetime(2026, 12, 3, 3, 0, tzinfo=z))
    assert r["status"] == "skipped"


def test_run_once_idle_and_no_report_in_test_mode():
    z = ZoneInfo("Europe/Berlin")
    class C:
        def claim(self): return {"mode": "test", "reel": None}
    assert run_once(cfg(), C(), now=datetime(2026, 12, 3, 8, 0, tzinfo=z))["status"] == "idle"


def test_cover_is_opening_frame_with_hook_and_notice():
    from tenant_reels.render import COVER_T, HOOK_SECONDS, LABEL_SECONDS, XFADE, cover_time, scene_durations
    for total in (30.0, 40.0, 45.0):
        t = cover_time(5, total)
        assert t == COVER_T < min(HOOK_SECONDS, LABEL_SECONDS)          # hook and AI notice are visible
        assert t < scene_durations(5, total)[0] - XFADE                  # still inside the first scene


def test_piper_uses_configured_binary(tmp_path, monkeypatch):
    from tenant_reels import voices
    from tenant_reels.config import Config
    from tenant_reels.voice_policy import decide_voice

    model = tmp_path / "en.onnx"
    model.write_bytes(b"x")
    seen = {}

    def fake_run(cmd, **kw):
        seen["cmd"] = cmd
        dest = tmp_path / "v.wav"
        dest.write_bytes(b"0" * 3000)
        class R:
            returncode = 0
        return R()

    monkeypatch.setattr(voices.subprocess, "run", fake_run)
    cfg = Config.from_env({"TENANT_ID": "adtec", "TR_GENERIC_VOICE_ENGINE": "piper",
                           "TR_PIPER_MODEL_EN": str(model), "TR_PIPER_BIN": "/opt/tenant-reels/.venv/bin/piper"})
    got, why = voices.synthesize(cfg, decide_voice("Someone", "en"), "Someone", "hello world", tmp_path / "v.wav")
    assert got and why.startswith("ok piper")
    assert seen["cmd"][0] == "/opt/tenant-reels/.venv/bin/piper"


def test_piper_french_missing_even_if_english_model_present(tmp_path, monkeypatch):
    from tenant_reels import voices
    from tenant_reels.config import Config
    from tenant_reels.voice_policy import decide_voice

    model = tmp_path / "en.onnx"
    model.write_bytes(b"x")
    def boom(*a, **k):
        raise AssertionError("piper must not be called without a French model")
    monkeypatch.setattr(voices.subprocess, "run", boom)
    cfg = Config.from_env({"TENANT_ID": "adtec", "TR_GENERIC_VOICE_ENGINE": "piper",
                           "TR_PIPER_MODEL_EN": str(model), "TR_PIPER_MODEL_FR": ""})
    got, why = voices.synthesize(cfg, decide_voice("Etuge Lovert", "fr"), "Etuge Lovert", "Bonjour", tmp_path / "v.wav")
    assert got is None and "piper_model_missing" in why


def test_mls_credit_appended_once_to_all_platforms():
    from tenant_reels.voices import MLS_FR_CREDIT, credited_captions, credit_line, with_credit
    assert credit_line("ok piper fr_FR-mls-medium speaker=0") == MLS_FR_CREDIT
    assert credit_line("", "/opt/tenant-reels/assets/voices/fr_FR-mls-medium/fr_FR-mls-medium.onnx") == MLS_FR_CREDIT
    assert credit_line("ok piper en_US-ljspeech-medium speaker=0") == ""
    assert credit_line("ok firmin_en_v3 seed 7") == ""
    job = {"caption": "Un budget réaliste.", "title": "Budget",
           "captions": {"facebook": "fb text", "instagram": "ig text", "youtube": "yt text", "tiktok": "tt text"}}
    caps = credited_captions(job, MLS_FR_CREDIT)
    for k in ("facebook", "instagram", "youtube", "tiktok", "default"):
        assert caps[k].endswith(MLS_FR_CREDIT) and caps[k].count(MLS_FR_CREDIT) == 1
    assert caps["facebook"].startswith("fb text")
    assert with_credit(caps["facebook"], MLS_FR_CREDIT) == caps["facebook"]  # no duplicate


def test_credit_line_real_synthesis_status_wins_over_config_path():
    from tenant_reels.voices import UPMC_FR_CREDIT, credit_line
    upmc_path = "/opt/piper/voices/fr_FR-upmc-medium.onnx"
    # EN: Kokoro hat gesprochen. worker.py reicht cfg.piper_model_fr immer mit
    # durch – der Pfad darf keinen Piper-Nachweis in die englische Caption
    # bringen (Beleg: Test-Render 11.12.2026, "ok kokoro am_michael" mit
    # UPMC-Piper-Credit in allen Captions).
    assert credit_line("ok kokoro am_michael", upmc_path) == ""
    assert credit_line("ok kokoro ff_siwis", "/opt/piper/voices/fr_FR-mls-medium.onnx") == ""
    # FR: Piper upmc hat gesprochen – der Status allein trägt den Nachweis,
    # auch ganz ohne mitgereichten Pfad.
    assert credit_line("ok piper fr_FR-upmc-medium speaker=1") == UPMC_FR_CREDIT


def test_portal_payload_includes_voice_credit_and_captions():
    from tenant_reels.voices import MLS_FR_CREDIT
    from tenant_reels.worker import portal_payload
    caps = {k: f"{k} cap\n\n{MLS_FR_CREDIT}" for k in ("facebook", "instagram", "youtube", "tiktok")}
    body = portal_payload({"status": "test_rendered", "duration": 40, "video_url": "https://v.test/a.mp4",
                           "cover_url": "https://v.test/a.jpg", "voice_credit": MLS_FR_CREDIT, "captions": caps}, False)
    assert body["status"] == "rendered"
    assert body["voiceCredit"] == MLS_FR_CREDIT
    assert body["captions"]["youtube"].endswith(MLS_FR_CREDIT)
    assert set(body["captions"]) == {"facebook", "instagram", "youtube", "tiktok"}
    none = portal_payload({"status": "test_rendered", "duration": 40, "video_url": "https://v.test/a.mp4",
                           "cover_url": "https://v.test/a.jpg"}, False)
    assert "voiceCredit" not in none and "captions" not in none


def test_piper_passes_speaker_and_reports_model_stem(tmp_path, monkeypatch):
    from tenant_reels import voices
    from tenant_reels.config import Config
    from tenant_reels.voice_policy import decide_voice

    model = tmp_path / "fr_FR-mls-medium.onnx"
    model.write_bytes(b"x")
    seen = {}

    def fake_run(cmd, **kw):
        seen["cmd"] = cmd
        (tmp_path / "v.wav").write_bytes(b"0" * 3000)
        class R:
            returncode = 0
        return R()

    monkeypatch.setattr(voices.subprocess, "run", fake_run)
    cfg = Config.from_env({"TENANT_ID": "adtec", "TR_GENERIC_VOICE_ENGINE": "piper",
                           "TR_PIPER_MODEL_FR": str(model), "TR_PIPER_BIN": "/opt/x/piper", "TR_PIPER_SPEAKER_FR": "0"})
    d = decide_voice("Etuge Lovert", "fr")
    assert d.mode == "generic_ai"
    got, why = voices.synthesize(cfg, d, "Etuge Lovert", "Bonjour", tmp_path / "v.wav")
    assert got and why == "ok piper fr_FR-mls-medium speaker=0"
    assert seen["cmd"][:6] == ["/opt/x/piper", "-m", str(model), "-s", "0", "-f"]


def test_publish_env_uses_per_platform_credited_captions(tmp_path):
    from tenant_reels.config import Config
    from tenant_reels.publish import publish_env
    from tenant_reels.voices import MLS_FR_CREDIT
    caps = {k: f"{k}\n\n{MLS_FR_CREDIT}" for k in ("facebook", "instagram", "youtube")}
    env = publish_env(Config.from_env({"TENANT_ID": "adtec"}), tmp_path / "v.mp4", caps["facebook"], "https://v", "Title", captions=caps)
    assert env["FB_DESCRIPTION"].endswith(MLS_FR_CREDIT) and env["IG_CAPTION"].startswith("instagram")
    assert env.get("SKIP_YOUTUBE") == "1" or env["YT_DESCRIPTION"].startswith("youtube")


def test_publish_env_passes_youtube_client_credentials_only_when_set(tmp_path):
    from tenant_reels.publish import publish_env
    token_file = tmp_path / "yt_token.json"
    token_file.write_text("{}")
    video = tmp_path / "v.mp4"
    # Token file present + credentials in the tenant env: both are passed
    # through, so post_youtube.py can refresh the access token (~1 h life).
    env = publish_env(cfg(YT_TOKEN_FILE=str(token_file), YT_CLIENT_ID="cid-123", YT_CLIENT_SECRET="cs-456"),
                      video, "cap", "https://v", "Title")
    assert env["SKIP_YOUTUBE"] == "0"
    assert env["YT_CLIENT_ID"] == "cid-123" and env["YT_CLIENT_SECRET"] == "cs-456"
    # Token file present, no credentials set: nothing is invented or passed.
    env = publish_env(cfg(YT_TOKEN_FILE=str(token_file)), video, "cap", "https://v", "Title")
    assert env["SKIP_YOUTUBE"] == "0"
    assert "YT_CLIENT_ID" not in env and "YT_CLIENT_SECRET" not in env
    # Only one of the two set: only that one is passed through.
    env = publish_env(cfg(YT_TOKEN_FILE=str(token_file), YT_CLIENT_ID="cid-123"), video, "cap", "https://v", "Title")
    assert env["YT_CLIENT_ID"] == "cid-123" and "YT_CLIENT_SECRET" not in env
    # Credentials set but no token file: YouTube stays skipped and the
    # credentials are not passed either.
    env = publish_env(cfg(YT_CLIENT_ID="cid-123", YT_CLIENT_SECRET="cs-456"), video, "cap", "https://v", "Title")
    assert env["SKIP_YOUTUBE"] == "1"
    assert "YT_CLIENT_ID" not in env and "YT_CLIENT_SECRET" not in env


def test_youtube_client_secret_not_in_repr():
    assert "cs-456" not in repr(cfg(YT_CLIENT_SECRET="cs-456"))


def _kokoro_cfg(tmp_path):
    from tenant_reels.config import Config
    env = {"TENANT_ID": "adtec", "TR_GENERIC_VOICE_ENGINE": "kokoro",
           "TR_KOKORO_VOICE_EN": "am_michael", "TR_KOKORO_VOICE_FR": "ff_siwis"}
    for key, name in (("TR_KOKORO_PYTHON", "python"), ("TR_KOKORO_MODEL", "model.onnx"),
                      ("TR_KOKORO_VOICES", "voices.bin"), ("TR_KOKORO_SCRIPT", "kokoro_voice.py")):
        p = tmp_path / name
        p.write_bytes(b"x")
        env[key] = str(p)
    return Config.from_env(env)


def _fake_kokoro_run(seen):
    def fake_run(cmd, **kw):
        seen.append([str(a) for a in cmd])
        for arg in cmd:
            if str(arg).endswith(".wav"):
                Path(arg).write_bytes(b"0" * 3000)

        class R:
            returncode = 0
        return R()
    return fake_run


def test_kokoro_passes_lang_en_us(tmp_path, monkeypatch):
    # Regression: Ohne --lang phonemisiert der NDASI-Wrapper mit Default
    # fr-fr – englischer Text klang französisch (EN-Reel e5ce5d31, 13.12.2026).
    from tenant_reels import voices
    from tenant_reels.voice_policy import decide_voice
    seen = []
    monkeypatch.setattr(voices.subprocess, "run", _fake_kokoro_run(seen))
    got, why = voices.synthesize(_kokoro_cfg(tmp_path), decide_voice("Someone", "en"),
                                 "Someone", "hello world", tmp_path / "v.wav")
    assert got is not None
    assert why == "ok kokoro am_michael lang=en-us"
    cmd = next(c for c in seen if "--voice" in c)
    assert cmd[cmd.index("--voice") + 1] == "am_michael"
    assert cmd[cmd.index("--lang") + 1] == "en-us"


def test_kokoro_passes_lang_fr_fr(tmp_path, monkeypatch):
    from tenant_reels import voices
    from tenant_reels.voice_policy import decide_voice
    seen = []
    monkeypatch.setattr(voices.subprocess, "run", _fake_kokoro_run(seen))
    got, why = voices.synthesize(_kokoro_cfg(tmp_path), decide_voice("Etuge Lovert", "fr"),
                                 "Etuge Lovert", "Bonjour le monde", tmp_path / "v.wav")
    assert got is not None
    assert why == "ok kokoro ff_siwis lang=fr-fr"
    cmd = next(c for c in seen if "--voice" in c)
    assert cmd[cmd.index("--voice") + 1] == "ff_siwis"
    assert cmd[cmd.index("--lang") + 1] == "fr-fr"
