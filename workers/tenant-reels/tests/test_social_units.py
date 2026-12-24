"""Struktur-Tests fuer den Social-Ausloeser (tenant-social@) und den Reporter.

Der Social-Job POST /api/jobs/social existierte lange ohne jeden Ausloeser:
kein Timer, kein Cron. Diese Tests halten die gebauten Units gegen die
bestehenden Muster (tenant-blog@) fest und pruefen die Fehler-Erkennung des
Reporters (nur echte Fehler, einfache Saetze, keine Rohwerte in der Meldung).
"""
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]          # Repo-Wurzel
WORKER = Path(__file__).resolve().parents[1]        # workers/tenant-reels
SYSTEMD = WORKER / "systemd"


def read(p: Path) -> str:
    return p.read_text(encoding="utf-8")


def load_reporter():
    spec = importlib.util.spec_from_file_location(
        "tenant_social_report", ROOT / "ops" / "tenant_social_report.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_social_service_mirrors_blog_pattern():
    blog = read(SYSTEMD / "tenant-blog@.service")
    social = read(SYSTEMD / "tenant-social@.service")
    for marker in ("EnvironmentFile=/etc/tenant-reels/%i.env",
                   "EnvironmentFile=-/etc/portal-cron/%i.env",
                   "Type=oneshot", "not configured", "CRON_SECRET",
                   "PORTAL_BASE_URL", '--max-time 600', "TimeoutStartSec=700"):
        assert marker in blog, marker
        assert marker in social, marker
    assert "/api/jobs/social" in social
    assert "/api/jobs/blog" not in social


def test_social_timer_every_15_minutes_and_disabled_note():
    timer = read(SYSTEMD / "tenant-social@.timer")
    assert "OnCalendar=*:0/15" in timer
    assert "Installed disabled" in timer
    assert "WantedBy=timers.target" in timer


def test_social_report_wiring_mirrors_blog_reporter():
    dropin = read(SYSTEMD / "tenant-social@.service.d" / "report.conf")
    unit = read(SYSTEMD / "tenant-social-report@.service")
    assert "OnFailure=tenant-social-report@%i.service" in dropin
    assert "ExecStartPost=-/usr/bin/python3 /opt/tenant-social-report/tenant_social_report.py %i" in dropin
    assert "/opt/tenant-social-report/tenant_social_report.py %i" in unit


def test_deploy_installs_social_units_but_enables_nothing():
    deploy = read(WORKER / "deploy" / "deploy.sh")
    for name in ("tenant-social@.service", "tenant-social@.timer",
                 "tenant-social-report@.service", "tenant_social_report.py",
                 "tenant-social@.service.d"):
        assert name in deploy, name
    assert "systemctl enable" not in deploy
    assert "systemctl start" not in deploy


def test_reporter_silent_on_normal_results():
    rep = load_reporter()
    assert rep.run_error({"http": 200, "body": {"ok": True, "gated": 3, "published": 0}}) == []
    assert rep.run_error({"http": 200, "body": {"ok": True, "gated": 0, "published": 2}}) == []
    # Plattform nicht konfiguriert / Warteschlange leer ist Betrieb, kein Fehler.
    assert rep.run_error({"http": 200, "body": {"ok": True, "database": "missing"}}) == []


def test_reporter_flags_real_errors_in_plain_language():
    rep = load_reporter()
    for run in (None,
                {"http": None, "body": None},
                {"http": 500, "body": {"ok": False, "error": "boom-secret-xyz"}},
                {"http": 503, "body": None},
                {"http": 200, "body": {"ok": False}}):
        reasons = rep.run_error(run)
        assert reasons, run
        joined = " ".join(reasons)
        assert "boom-secret-xyz" not in joined      # keine Rohwerte in der Meldung
        assert "500" not in joined and "503" not in joined


def test_reporter_parses_journal_run_line():
    rep = load_reporter()
    line = json.dumps({"MESSAGE": 'social job HTTP 200 body: {"ok": true, "gated": 1}',
                       "__REALTIME_TIMESTAMP": "123"})
    runs = []
    # journal_runs ist an subprocess gebunden; hier nur die Zeilen-Logik pruefen:
    m = rep.RUN_LINE.search(json.loads(line)["MESSAGE"])
    assert m and m.group(1) == "200"
    assert json.loads(m.group(2))["gated"] == 1
    assert runs == []
