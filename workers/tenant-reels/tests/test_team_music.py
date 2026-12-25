"""Phase 4 team client tests: team_music_for against a fake MCP
server (stdlib http.server in a thread). Verifies the record shape
both brands rely on: success carries path + both logs; a rejected
composition and a failed gate are honest ok=False results, and a
dead service is a named error – never an exception."""
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tenant_reels import team_music


def _serve(plan):
    class H(BaseHTTPRequestHandler):
        def do_POST(self):
            length = int(self.headers.get("Content-Length") or 0)
            self.rfile.read(length)
            body = json.dumps({"result": plan}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"


def _plan(tmp_path, accepted=True, render_ok=True):
    wav = tmp_path / "bed.wav"
    wav.write_bytes(b"RIFFfake")
    return {"direction_log": [{"station": "audio"}],
            "composition_log": {"genre": "gospel", "bpm": 110},
            "composition": {"genre": "gospel", "fingerprint": {}},
            "beat_grid": {"bpm": 110},
            "composition_accepted": accepted,
            "render": {"ok": render_ok, "path": str(wav),
                       "real_notes_gate": {"ok": render_ok}}}


def test_team_music_success(tmp_path, monkeypatch):
    srv, url = _serve(_plan(tmp_path))
    monkeypatch.setattr(team_music, "MCP_URL", url)
    try:
        res = team_music.team_music_for(["One.", "Two."], [5.0, 5.0],
                                        brand="test", dest_dir=tmp_path)
    finally:
        srv.shutdown()
    assert res["ok"] and res["path"]
    assert res["composition_log"]["genre"] == "gospel"
    assert res["direction_log"]


def test_team_music_not_accepted(tmp_path, monkeypatch):
    srv, url = _serve(_plan(tmp_path, accepted=False))
    monkeypatch.setattr(team_music, "MCP_URL", url)
    try:
        res = team_music.team_music_for(["One."], [5.0], brand="test")
    finally:
        srv.shutdown()
    assert not res["ok"] and "not accepted" in res["error"]
    assert res["composition_log"]  # record still rides along


def test_team_music_gate_failure(tmp_path, monkeypatch):
    srv, url = _serve(_plan(tmp_path, render_ok=False))
    monkeypatch.setattr(team_music, "MCP_URL", url)
    try:
        res = team_music.team_music_for(["One."], [5.0], brand="test")
    finally:
        srv.shutdown()
    assert not res["ok"] and "gate" in res["error"]


def test_team_music_service_down(monkeypatch):
    monkeypatch.setattr(team_music, "MCP_URL", "http://127.0.0.1:1")
    monkeypatch.setattr(team_music, "TIMEOUT_S", 2.0)
    res = team_music.team_music_for(["One."], [5.0], brand="test")
    assert not res["ok"] and "team MCP call failed" in res["error"]
