"""Kreativ-Stufe (Firmin 24.12.2026): Uebergangs-Bibliothek aus dem
Schnitt-/Regie-Plan, benanntes Color Grading, Themen-Bauchbinden.

Der Plan ist deterministisch (kein Zufall), die Gesamtlaenge bleibt exakt,
zu kurze Szenen fallen ehrlich auf den harten Schnitt zurueck, und der
Legacy-Pfad (creative=None) bleibt unveraendert.
"""
import shutil
import subprocess
from pathlib import Path

import pytest

from tenant_reels import creative, render

pytestmark_ffmpeg = pytest.mark.skipif(not (shutil.which("ffmpeg") and shutil.which("ffprobe")),
                                       reason="ffmpeg required")

SCRIPT = ("Alpha beta gamma delta epsilon. Zeta eta theta iota kappa. "
          "House building starts now with great care. Lambda mu nu xi omicron.")
KEYWORDS = ["house building"]


# ------------------------------------------------------------------ Plan-Regeln

def test_split_sentences():
    assert creative.split_sentences(SCRIPT) == [
        "Alpha beta gamma delta epsilon.", "Zeta eta theta iota kappa.",
        "House building starts now with great care.", "Lambda mu nu xi omicron."]
    assert creative.split_sentences("") == []
    assert creative.split_sentences("Nur ein Satz ohne Punkt") == ["Nur ein Satz ohne Punkt"]


def test_owners_follow_character_share():
    owners = creative.sentence_owners(4, 12.0, creative.split_sentences(SCRIPT))
    assert owners == [0, 1, 2, 3]
    # Zwei Szenen in einem langen Satz teilen sich den Satz-Index.
    owners = creative.sentence_owners(4, 12.0, ["Ein sehr langer Satz der fast alles fuellt hier.",
                                                "Kurz."])
    assert owners[0] == owners[1] == 0


def test_section_sentences_keyword_accent_insensitive():
    sents = ["Les materiaux d'abord.", "Le ciment arrive demain.", "Rien ici."]
    # Satz 0 ist nie ein Wechsel (dort steht die Eroeffnungs-Bauchbinde) -
    # auch dann nicht, wenn er das Keyword enthaelt (Akzent-tolerant geprueft).
    assert creative.section_sentences(sents, ["matériaux"]) == {}
    assert creative.section_sentences(sents, ["ciment"]) == {1: "ciment"}
    assert creative.section_sentences(sents, []) == {}


def test_plan_rules_sentence_section_hard():
    plan = creative.build_creative_plan(4, 12.0, SCRIPT, KEYWORDS, title="T", subtitle="Brand")
    types = [(t["type"], t["reason"]) for t in plan["transitions"]]
    assert types == [("fade", "sentence_change"),
                     ("fadeblack", "section_change"),
                     ("dissolve", "sentence_change")]
    # Gesamtlaenge exakt: n * d - Blenden-Summe == total.
    d = plan["scene_duration_s"]
    assert abs(4 * d - sum(t["duration_s"] for t in plan["transitions"]) - 12.0) < 0.01
    lts = plan["lower_thirds"]
    assert lts[0]["kind"] == "hook" and lts[0]["applied"] is True
    assert lts[1]["kind"] == "section" and lts[1]["title"] == "house building"
    assert lts[1]["start_s"] == pytest.approx(2 * d, abs=0.01)
    assert plan["grade"]["name"] == "Salomon Warm Documentary"
    assert plan["grade"]["applied"] is True


def test_plan_same_sentence_is_hard():
    plan = creative.build_creative_plan(4, 12.0, "Ein einziger langer Satz ohne weiteren Punkt", [])
    assert all(t["type"] == "hard" and t["reason"] == "same_sentence" for t in plan["transitions"])


def test_plan_rotation_and_fadewhite_sparsam():
    script = " ".join(f"Satz Nummer {i} hier." for i in range(12))
    plan = creative.build_creative_plan(12, 44.0, script, [])
    types = [t["type"] for t in plan["transitions"]]
    assert types[:6] == ["fade", "dissolve", "wipeleft", "fade", "slideright", "fadewhite"]
    assert types.count("fadewhite") == 1          # sparsam: 1 von 11
    assert set(types) <= set(creative.SENTENCE_ROTATION) | {"fadeblack", "hard"}


def test_plan_clamps_short_scenes_to_hard():
    plan = creative.build_creative_plan(8, 4.0, SCRIPT, KEYWORDS, title="T")
    # d = (4 + Blenden)/8 bleibt < 2,5 * 0,30 -> Satz-Blenden fallen auf hart zurueck.
    for t in plan["transitions"]:
        if t["duration_s"] == 0.0 and t["reason"] == "scene_too_short":
            assert t["planned_type"] in creative.SENTENCE_ROTATION + ("fadeblack",)
            assert t["applied"] is True


def test_plan_lower_third_not_in_endcard_window():
    # Themenwechsel erst in der letzten Szene -> Bauchbinde wuerde in die
    # Endkarte laufen und wird ehrlich als nicht angewendet vermerkt.
    script = "Erster Satz hier. Zweiter Satz hier. Dritter Satz hier. House building am Ende."
    plan = creative.build_creative_plan(4, 12.0, script, KEYWORDS, title="T")
    section_lts = [lt for lt in plan["lower_thirds"] if lt["kind"] == "section"]
    assert section_lts and section_lts[0]["applied"] is False
    assert section_lts[0]["reason"] == "endcard_window"


def test_plan_deterministic():
    a = creative.build_creative_plan(6, 30.0, SCRIPT, KEYWORDS, title="T", subtitle="B")
    b = creative.build_creative_plan(6, 30.0, SCRIPT, KEYWORDS, title="T", subtitle="B")
    assert a == b


# ------------------------------------------------------------------ Filter-Bau

def _tf(tmp_path):
    tf = {}
    for k in ("hook", "label", "end"):
        p = tmp_path / f"{k}.txt"
        p.write_text(k, encoding="utf-8")
        tf[k] = p
    return tf


def test_creative_filter_contains_library_grade_and_tpad(tmp_path):
    plan = creative.build_creative_plan(4, 12.0, SCRIPT, KEYWORDS, title="T", subtitle="Brand")
    lt = tmp_path / "lt.txt"
    lt.write_text("house building", encoding="utf-8")
    flt = render.build_filter_creative(4, 12.0, _tf(tmp_path), {1: {"title": lt}}, plan)
    assert "xfade=transition=fade:" in flt
    assert "xfade=transition=fadeblack:" in flt
    assert "xfade=transition=dissolve:" in flt
    assert "tpad=stop_mode=clone" in flt
    assert creative.GRADE_VF in flt
    assert "vignette=angle=PI/7" in flt
    # Eroeffnungs-Bauchbinde (Hook mit Platte) + Themen-Bauchbinde verdrahtet.
    assert flt.count("boxcolor=black@0.62") >= 2


def test_legacy_filter_unchanged(tmp_path):
    flt = render.build_filter(3, 12.0, _tf(tmp_path), True)
    assert flt.count("xfade=transition=fade:") == 2
    assert creative.GRADE_VF not in flt
    assert "tpad" not in flt


# ------------------------------------------------------------------ End-to-End

def _color_clip(path: Path, color: str, dur: float = 5.0) -> Path:
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-f", "lavfi", "-i",
                    f"color=c={color}:s=540x960:r=30:d={dur}",
                    "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-an", str(path)],
                   check=True, capture_output=True)
    return path


def _silence(path: Path, dur: float) -> Path:
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
                    "-t", str(dur), str(path)], check=True, capture_output=True)
    return path


def _frame_mean_rgb(path: Path, t: float):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t}", "-i", str(path),
                          "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True).stdout
    n = len(raw) // 3
    assert n > 0
    return (sum(raw[0::3]) / n, sum(raw[1::3]) / n, sum(raw[2::3]) / n)


def _white_pixels_in_zone(path: Path, t: float, y0: int, y1: int) -> int:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t}", "-i", str(path),
                          "-frames:v", "1", "-vf", f"crop=1080:{y1 - y0}:0:{y0}",
                          "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True).stdout
    return sum(1 for i in range(0, len(raw) - 2, 3)
               if raw[i] > 235 and raw[i + 1] > 235 and raw[i + 2] > 235)


@pytestmark_ffmpeg
def test_render_creative_end_to_end(tmp_path):
    scenes = [_color_clip(tmp_path / f"c{i}.mp4", c)
              for i, c in enumerate(("red", "green", "blue", "yellow"))]
    audio = _silence(tmp_path / "a.wav", 12.0)
    plan = creative.build_creative_plan(4, 12.0, SCRIPT, KEYWORDS, title="Titel", subtitle="Brand")
    out = tmp_path / "out.mp4"
    rr = render.render(scenes, audio, out, total=12.0, hook="Hook Text",
                       label="AI-generated content", endcard="Brand\nbrand.example",
                       workdir=tmp_path / "wd", creative=plan)
    # Gesamtlaenge exakt erhalten.
    assert abs(rr["probe"]["duration"] - 12.0) < 0.35
    assert rr["creative"]["grade"]["applied"] is True
    assert [t["type"] for t in rr["creative"]["transitions"]] == ["fade", "fadeblack", "dissolve"]
    d = plan["scene_duration_s"]
    # Mitten im Dip-to-Black (Themengrenze bei Szene 2) ist das Bild dunkel.
    r, g, b = _frame_mean_rgb(out, 2 * d + 0.22)
    assert r + g + b < 90, (r, g, b)
    # Themen-Bauchbinde: weisse Schrift im Bauchbinden-Band (um h*0.62) auf
    # der blauen Szene, 1 s nach Bauchbinden-Start.
    whites = _white_pixels_in_zone(out, 2 * d + 1.0, 950, 1300)
    assert whites > 150, whites
    # Reine Szene davor (gruen) bleibt ohne Bauchbinden-Weiss im Band.
    whites_before = _white_pixels_in_zone(out, d + 0.8, 950, 1300)
    assert whites_before < whites


@pytestmark_ffmpeg
def test_render_mixed_hard_and_xfade_chain(tmp_path):
    """Regression: harte Schnitte (concat) und xfade-Blenden im selben Graph.
    concat liefert Zeitbasis 1/1000000, xfade verlangt 1/FPS - ohne settb
    brach der Graph am ersten xfade nach einem concat ab
    ("First input link main timebase do not match")."""
    script = ("One very long sentence that takes most of the time here yes. "
              "Short. House building now. End.")
    scenes = [_color_clip(tmp_path / f"m{i}.mp4", c)
              for i, c in enumerate(("red", "green", "blue", "yellow", "purple"))]
    audio = _silence(tmp_path / "a.wav", 10.0)
    plan = creative.build_creative_plan(5, 10.0, script, KEYWORDS, title="T", subtitle="B")
    types = [t["type"] for t in plan["transitions"]]
    assert "hard" in types and "fadeblack" in types, types
    out = tmp_path / "mixed.mp4"
    rr = render.render(scenes, audio, out, total=10.0, hook="Hook",
                       label="AI-generated content", endcard="Brand\nbrand.example",
                       workdir=tmp_path / "wd", creative=plan)
    assert abs(rr["probe"]["duration"] - 10.0) < 0.35


@pytestmark_ffmpeg
def test_grade_warms_the_picture(tmp_path):
    clip = _color_clip(tmp_path / "c.mp4", "0x8a6f4d")
    audio = _silence(tmp_path / "a.wav", 4.0)
    legacy = tmp_path / "legacy.mp4"
    render.render([clip], audio, legacy, total=4.0, hook="H", label="L",
                  endcard="E", workdir=tmp_path / "wl")
    plan = creative.build_creative_plan(1, 4.0, "Ein Satz.", [], title="T")
    graded = tmp_path / "graded.mp4"
    render.render([clip], audio, graded, total=4.0, hook="H", label="L",
                  endcard="E", workdir=tmp_path / "wg", creative=plan)
    lr, lg, lb = _frame_mean_rgb(legacy, 2.0)
    gr, gg, gb = _frame_mean_rgb(graded, 2.0)
    # Warmer Look: Rot-Blau-Abstand waechst, Bild wird nicht einfach heller.
    assert (gr - gb) > (lr - lb) + 3, ((lr, lg, lb), (gr, gg, gb))
