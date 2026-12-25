"""Phase 4 team client (Firmin team rule, 18.12.2026): Regie +
Komponist work on EVERY production of this brand.

Thin stdlib client for the salomon-rocks MCP service
(127.0.0.1:18093, tool ``produce_team_music``): the service builds the
direction plan, runs the composer (director brief -> composition ->
director acceptance, max 2 correction rounds) and renders the accepted
composition from REAL library samples only (real-notes gate). This
module never synthesises anything itself; it only asks the team and
reports honestly.

Contract for callers:
- ``team_music_for(sentences, durations, ...)`` returns a dict:
  {ok, path, direction_log, composition_log, composition, beat_grid,
   render, error}. ``ok`` is True only when the team accepted the
  composition AND the real-notes render passed its gate.
- Any failure (service down, not accepted, gate failed) returns
  ok=False with a named ``error`` – the caller records the attempt and
  falls back to its existing music path (named fallback, never a
  silent switch), exactly like the repair rule demands: nonsense or
  failure is surfaced, never adopted silently.
"""
from __future__ import annotations

import json
import os
import urllib.request
from pathlib import Path

MCP_URL = os.environ.get("TEAM_MCP_URL", "http://127.0.0.1:18093")
# A team render of a ~60 s composition takes minutes (real sample
# preparation + the pure-Python mastering chain, longer under load);
# callers run inside timer production jobs, not interactively, so
# the timeout is generous but bounded – on timeout the caller falls
# back to its existing music path (named in its run record).
TIMEOUT_S = float(os.environ.get("TEAM_MCP_TIMEOUT_S", "1800"))


def _post_tool(tool: str, payload: dict) -> dict:
    req = urllib.request.Request(
        f"{MCP_URL}/{tool}", method="POST",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:
        return json.loads(resp.read().decode("utf-8"))["result"]


def team_music_for(sentences, sentence_durations, *, brand: str,
                   genre: str = "", theme: str = "", seed=0,
                   dest_dir=None, name: str = "",
                   target_duration_s=None,
                   style_profile: dict | None = None) -> dict:
    """Ask the Regie/Komponist team for this production's music bed.

    On success the rendered WAV is copied to ``dest_dir`` (when given)
    and ``path`` points at the copy; otherwise ``path`` is the MCP
    service's team_renders path. All logs of the team run are returned
    for the caller's run record (direction_log + composition_log are
    mandatory record fields since Phase 4)."""
    payload = {"sentences": list(sentences),
               "sentence_durations": list(sentence_durations),
               "brand": brand, "genre": genre, "theme": theme,
               "seed": seed, "name": name or None,
               "style_profile": style_profile}
    if target_duration_s:
        payload["target_duration_s"] = float(target_duration_s)
    try:
        plan = _post_tool("produce_team_music", payload)
    except Exception as exc:
        return {"ok": False, "path": None, "direction_log": [],
                "composition_log": {}, "composition": None,
                "beat_grid": None, "render": None,
                "error": f"team MCP call failed: {exc!r}"[:300]}
    render = plan.get("render") or {}
    base = {"direction_log": plan.get("direction_log") or [],
            "composition_log": plan.get("composition_log") or {},
            "composition": plan.get("composition"),
            "beat_grid": plan.get("beat_grid"),
            "render": render,
            "accepted": bool(plan.get("composition_accepted"))}
    if not plan.get("composition_accepted"):
        return {**base, "ok": False, "path": None,
                "error": "composition not accepted by the director "
                         "(team verdict in composition_log)"}
    if not render.get("ok"):
        return {**base, "ok": False, "path": None,
                "error": "real-notes render gate failed: "
                         + str(render.get("error")
                               or (render.get("real_notes_gate") or {}))}
    src = Path(render.get("fitted_path") or render.get("path") or "")
    if not src.exists():
        return {**base, "ok": False, "path": None,
                "error": f"team render file missing: {src}"}
    path = src
    if dest_dir:
        import shutil
        dest = Path(dest_dir)
        dest.mkdir(parents=True, exist_ok=True)
        path = dest / f"team_music{src.suffix or '.wav'}"
        shutil.copyfile(src, path)
    return {**base, "ok": True, "path": str(path), "error": ""}
