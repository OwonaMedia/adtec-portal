import json
import shutil
import subprocess
from pathlib import Path

import pytest
from tenant_reels.config import Config
from tenant_reels.worker import process_job

pytestmark = pytest.mark.skipif(not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="ffmpeg required")
FIX = Path(__file__).resolve().parent.parent / "fixtures" / "jobs"


def make_assets(d: Path):
    d.mkdir(parents=True)
    for i, c in enumerate(("0x335577", "0x775533", "0x557733", "0x553377")):
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-f", "lavfi", "-i", f"color=c={c}:s=1200x1800", "-frames:v", "1", str(d / f"a{i}.jpg")],
                       check=True, capture_output=True)


@pytest.mark.parametrize("fixture,tenant", [("fr_director.json", "adtec"), ("fr_director_nhy.json", "nhy")])
def test_fake_job_generic_voice_renders_in_test_mode(tmp_path, fixture, tenant):
    make_assets(tmp_path / "assets")
    cfg = Config.from_env({"TENANT_ID": tenant, "TR_WORK_DIR": str(tmp_path / "work"), "TR_ASSET_DIRS": str(tmp_path / "assets"),
                           "TR_PUBLIC_DIR": str(tmp_path / "public"), "TR_GENERIC_VOICE_ENGINE": "none"})
    assert cfg.test_mode
    res = process_job(json.loads((FIX / fixture).read_text()), cfg)
    assert res["status"] == "test_rendered", res
    assert (res["width"], res["height"]) == (1080, 1920) and 30 <= res["duration"] <= 45.5
    assert res["voice_mode"] == "generic_ai" and res["label_proof"]["ok"]
    assert res["is_ai_generated"] and res["containsSyntheticMedia"]
    assert res["music_source"] == "synth_fallback" and res["video_url"] == ""   # nothing published in test mode
    assert not (tmp_path / "public").exists()
