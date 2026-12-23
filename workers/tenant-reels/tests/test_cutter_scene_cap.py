"""Cutter-Deckel (Firmin 22.12.2026): Szenenzahl aus der Dauer statt fix 5.

Vorher: cfg.scenes = 5 fest -> bei 40 s immer 8,0-s-Szenen (~7,5 Schnitte/Min.).
Jetzt: n = ceil(total / 5 s), cfg.scenes bleibt die Untergrenze; die sichtbare
Szenenzeit (Rohdauer - XFADE-Ueberblendung) bleibt <= 5 s. Messwerte (Schnitte/Min.,
laengste Szene) landen als `cut` im Job-Report - kein hartes Gate.
"""
from pathlib import Path

from tenant_reels import media, render


def test_scene_count_from_cap():
    assert render.scene_count_for_duration(40.0) == 8    # 40-s-Job -> 8 Szenen
    assert render.scene_count_for_duration(20.0) == 4    # 20-s-Job -> 4 Szenen
    assert render.scene_count_for_duration(30.0) == 6
    assert render.scene_count_for_duration(45.0) == 9
    assert render.scene_count_for_duration(41.0) == 9    # angefangene 5-s-Scheibe zaehlt
    assert render.scene_count_for_duration(39.9) == 8


def test_scene_count_minimum_is_floor():
    assert render.scene_count_for_duration(20.0, minimum=5) == 5
    assert render.scene_count_for_duration(40.0, minimum=5) == 8
    assert render.scene_count_for_duration(0.0, minimum=5) == 5


def test_visible_scene_time_within_cap():
    for total, n in ((40.0, 8), (20.0, 4), (30.0, 6), (45.0, 9)):
        m = render.cut_metrics(render.scene_durations(n, total))
        assert m["scenes"] == n
        assert m["longest_scene_s"] <= render.MAX_SCENE_SECONDS
        assert m["cap_ok"] is True
        assert m["cuts_per_min"] == round(n * 60.0 / total, 2)


def test_cut_metrics_empty_is_honest():
    m = render.cut_metrics([])
    assert m["scenes"] == 0 and m["cap_ok"] is False and m["longest_scene_s"] == 0.0


def test_top_up_scenes_extends_report_in_sync():
    scenes = [Path(f"s{i}.mp4") for i in range(5)]
    report = {"kinds": ["video"] * 5, "scene_source": ["thematic"] * 5,
              "scene_provider": ["pexels_video"] * 5, "video": 5, "pixabay": 0}
    out, rep = media.top_up_scenes(scenes, report, 8)
    assert len(out) == 8
    assert rep["kinds"] == ["video"] * 8
    assert rep["scene_source"] == ["thematic"] * 8
    assert rep["scene_provider"] == ["pexels_video"] * 8
    assert rep["video"] == 8
    assert out[5] == out[0] and out[7] == out[2]   # Rotation wie in pick_scenes


def test_top_up_scenes_noop_when_enough():
    scenes = [Path(f"s{i}.mp4") for i in range(8)]
    report = {"kinds": ["video"] * 8, "video": 8}
    out, rep = media.top_up_scenes(scenes, report, 8)
    assert out == scenes and rep["kinds"] == ["video"] * 8
