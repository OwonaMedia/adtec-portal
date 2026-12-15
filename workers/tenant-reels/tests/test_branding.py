"""Branding (bug + sting + outro): config defaults, fail-closed assets, real ffmpeg wiring."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest
from tenant_reels import branding, render
from tenant_reels.config import Config

HAVE_FFMPEG = bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def cfg(**kw):
    env = {"TENANT_ID": "demo", "TR_ASSET_DIRS": "/srv/assets/demo:/srv/assets/_shared"}
    env.update(kw)
    return Config.from_env(env)


def test_branding_default_off_and_path_derivation():
    c = cfg()
    assert c.branding_enabled is False
    assert c.branding_path == Path("/srv/assets/demo/branding")
    c2 = cfg(TR_BRANDING_ENABLED="1", TR_BRANDING_DIR="/tmp/bx")
    assert c2.branding_enabled is True and c2.branding_path == Path("/tmp/bx")
    assert cfg(TR_BRANDING_ENABLED="0").branding_enabled is False


def test_missing_assets_fail_closed(tmp_path):
    c = cfg(TR_BRANDING_ENABLED="1", TR_BRANDING_DIR=str(tmp_path))
    with pytest.raises(branding.BrandingError, match="BRANDING_ASSET_MISSING"):
        branding.resolve_assets(c)


def _mk(path: Path, *args: str):
    subprocess.run(["ffmpeg", "-nostdin", "-y", *args, str(path)], check=True, capture_output=True, timeout=120)


@pytest.fixture()
def brand_dir(tmp_path):
    d = tmp_path / "branding"
    d.mkdir()
    _mk(d / "bug.png", "-f", "lavfi", "-i", "color=c=red:s=470x125", "-frames:v", "1")
    _mk(d / "sting.wav", "-f", "lavfi", "-i", "sine=frequency=880:duration=2", "-ar", "48000")
    _mk(d / "outro-portrait.mp4", "-f", "lavfi", "-i", "color=c=0x003366:s=1080x1920:r=30:duration=2",
        "-f", "lavfi", "-i", "sine=frequency=220:duration=2", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac")
    return d


def _pixel(video: Path, t: float, x: int, y: int, tmp_path: Path):
    fr = render.extract_frame(video, t, tmp_path / f"f{t}.png")
    r = subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", str(fr), "-vf", f"crop=1:1:{x}:{y}",
                        "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, timeout=60)
    return tuple(r.stdout[:3])


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg required")
def test_apply_branding_wiring(tmp_path, brand_dir):
    reel = tmp_path / "reel.mp4"
    _mk(reel, "-f", "lavfi", "-i", "color=c=0x777777:s=1080x1920:r=30:duration=6",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac")
    c = cfg(TR_BRANDING_ENABLED="1", TR_BRANDING_DIR=str(brand_dir))
    info = branding.apply_branding(reel, c, tmp_path / "out")
    p = render.probe(info["file"])
    assert (p["width"], p["height"]) == (1080, 1920)
    assert abs(p["duration"] - 8.0) < 0.4, p          # reel 6 s + outro 2 s
    assert info["applied"] and abs(info["outro_seconds"] - 2.0) < 0.2
    r, g, b = _pixel(info["file"], 1.0, 200, 120, tmp_path)   # bug visible at second 1
    assert r > 150 and g < 110 and b < 110, (r, g, b)
    r, g, b = _pixel(info["file"], 4.5, 200, 120, tmp_path)   # bug gone again (3 s window)
    assert abs(r - 119) < 25 and abs(g - 119) < 25, (r, g, b)
    r, g, b = _pixel(info["file"], 7.5, 540, 960, tmp_path)   # outro end frame
    assert b > 60 and r < 60, (r, g, b)


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg required")
def test_process_job_with_branding(tmp_path, brand_dir):
    from tenant_reels.worker import process_job
    assets = tmp_path / "assets"
    assets.mkdir()
    for i, col in enumerate(("0x335577", "0x775533", "0x557733", "0x553377")):
        _mk(assets / f"a{i}.jpg", "-f", "lavfi", "-i", f"color=c={col}:s=1200x1800", "-frames:v", "1")
    job = {"id": "fake-branding-0001", "lang": "en", "author": "A N Other",
           "title": "Branding smoke", "hook": "Branding smoke hook",
           "script": "A short script for the branding smoke render.", "keywords": ["construction"]}
    c = Config.from_env({"TENANT_ID": "demo", "TR_WORK_DIR": str(tmp_path / "work"),
                         "TR_ASSET_DIRS": str(assets), "TR_PUBLIC_DIR": str(tmp_path / "public"),
                         "TR_GENERIC_VOICE_ENGINE": "none",
                         "TR_BRANDING_ENABLED": "1", "TR_BRANDING_DIR": str(brand_dir)})
    res = process_job(job, c)
    assert res["status"] == "test_rendered", res
    assert res["branding"]["enabled"] and res["branding"]["applied"]
    reel_s, outro_s = res["branding"]["reel_seconds"], res["branding"]["outro_seconds"]
    assert abs(res["duration"] - (reel_s + outro_s)) < 0.6, res["branding"]
    assert 30 <= reel_s <= 45.5      # the reel gate judged the pure reel, without the outro
