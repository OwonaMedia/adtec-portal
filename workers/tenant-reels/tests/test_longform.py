"""Long-form pillar: pure-function tests plus a small ffmpeg smoke render.

The pillar path is render-only by design: one contract test pins that the
longform module never imports the publishing path."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest
from tenant_reels import longform
from tenant_reels.config import Config
from tenant_reels.longform import (LFConfig, build_description, chapter_starts,
                                   episode_from_dict, estimate_seconds, find_markers,
                                   format_ts, load_episode, publish_plan,
                                   split_narration, validate_episode)

FIXTURES = Path(__file__).resolve().parents[3] / "tenants" / "adtec" / "longform"


def cfg(**kw):
    env = {"TENANT_ID": "adtec", "PORTAL_BASE_URL": "https://adtec.example", "CRON_SECRET": "x"}
    env.update(kw)
    return Config.from_env(env)


def episode(**kw):
    base = {"id": "adtec-ep99-test", "tenant": "adtec", "lang": "en", "author": "Example Construction",
            "title": "T", "hook": "H", "cta": "Talk to us.", "site_url": "adtec.example",
            "chapters": [{"title": f"C{i}", "narration": "word " * 120, "queries": ["construction"]}
                         for i in range(6)]}
    base.update(kw)
    return episode_from_dict(base)


def test_fixture_episodes_are_valid_drafts_with_figure_markers():
    for name in ("adtec_ep01_costs_en.json", "adtec_ep01_costs_fr.json"):
        ep = load_episode(FIXTURES / name)
        lf = LFConfig()
        assert validate_episode(ep, "adtec", lf) == []
        assert 480 <= estimate_seconds(ep, lf) <= 900
        markers = {m for _, m in find_markers(ep)}
        assert any(m.startswith("[[FIGURES_PENDING") for m in markers)


def test_production_validation_blocks_unresolved_markers():
    ep = load_episode(FIXTURES / "adtec_ep01_costs_en.json")
    problems = validate_episode(ep, "adtec", LFConfig(), for_production=True)
    assert any("FIGURES_PENDING" in p for p in problems)


def test_tenant_separation_is_enforced():
    ep = episode(tenant="nhy")
    problems = validate_episode(ep, "adtec", LFConfig())
    assert any("tenant mismatch" in p for p in problems)


def test_duration_window_guard():
    short = episode(chapters=[{"title": "C", "narration": "short text", "queries": ["x"]}])
    problems = validate_episode(short, "adtec", LFConfig())
    assert any("outside the 8-15 min pillar window" in p for p in problems)
    assert any(">= 4" in p for p in problems)


def test_split_narration_keeps_every_word_and_respects_cap():
    text = " ".join(f"Sentence number {i} explains one building stage clearly." for i in range(40))
    chunks = split_narration(text, max_chars=200)
    assert chunks and all(len(c) <= 200 for c in chunks)
    assert " ".join(chunks).split() == text.split()


def test_split_narration_handles_one_overlong_sentence():
    text = " ".join(["build"] * 300) + "."
    chunks = split_narration(text, max_chars=100)
    assert all(len(c) <= 100 for c in chunks)
    assert " ".join(chunks).split() == text.split()


def test_chapter_timestamps_start_at_zero_and_format():
    starts = chapter_starts([60.0, 90.0, 30.0], head_pad_s=1.0)
    assert starts == [1.0, 61.0, 151.0]
    assert format_ts(0) == "0:00"
    assert format_ts(65) == "1:05"
    assert format_ts(3661) == "1:01:01"


def test_description_has_chapters_cta_and_ai_notice():
    from tenant_reels.voice_policy import label_text
    ep = load_episode(FIXTURES / "adtec_ep01_costs_en.json")
    desc = build_description(ep, [70.0] * len(ep.chapters), LFConfig())
    assert "0:01" in desc and "Chapters:" in desc
    assert "WhatsApp" in desc                      # the consultation CTA
    assert label_text("generic_voice", "en") in desc  # truthful AI notice, tenant wording
    assert "adtec.ndasi.com" in desc


def test_publish_plan_is_data_only_and_avoids_the_reel_queue():
    ep = load_episode(FIXTURES / "adtec_ep01_costs_en.json")
    plan = publish_plan(ep, [70.0] * len(ep.chapters), LFConfig())
    assert plan["status"] == "not_executed"
    assert plan["youtube"]["mode"] == "scheduled_premiere"
    assert plan["youtube"]["publish_at"] == "2026-12-27T19:00:00+01:00"
    assert plan["facebook"]["mode"] == "page_video_upload"
    assert "not_used" in plan["portal_queue"]


def test_longform_never_imports_the_publish_path():
    src = Path(longform.__file__).read_text(encoding="utf-8")
    import_lines = [l.strip() for l in src.splitlines() if "import" in l]
    assert not any("publish" in l for l in import_lines)
    assert "pub.publish" not in src


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg missing")
def test_render_pillar_smoke(tmp_path):
    """Two tiny chapters, silent audio: the 16:9 assembly must probe correctly."""
    lf = LFConfig(min_seconds=0.0, max_seconds=60.0, head_pad_s=0.2, tail_pad_s=0.5,
                  hook_seconds=1.0, label_seconds=0.8, chapter_card_seconds=1.0)
    ep = episode()
    img = tmp_path / "scene.jpg"
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-f", "lavfi", "-i", "color=c=0x336699:s=1280x720",
                    "-frames:v", "1", str(img)], check=True, capture_output=True)
    audio = tmp_path / "audio.wav"
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-f", "lavfi", "-i",
                    "sine=frequency=440:sample_rate=48000", "-t", "4", "-ac", "2", str(audio)],
                   check=True, capture_output=True)
    out = tmp_path / "pillar.mp4"
    rr = longform.render_pillar([[img], [img]], [2.0, 2.0], audio, out, ep=ep,
                                label="AI-generated voice", lf=lf, workdir=tmp_path / "render")
    p = rr["probe"]
    assert (p["width"], p["height"]) == (1920, 1080)
    assert p["has_audio"] and 4.0 <= p["duration"] <= 5.5
