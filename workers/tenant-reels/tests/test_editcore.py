"""Edit-core transfer (Salomon Rocks V4 profile, 13.12.2026): sentence
timing, karaoke ASS, grade constant, premix filter and the new gates."""
import re
from pathlib import Path

import pytest

from tenant_reels import editcore
from tenant_reels.music import build_sidechain_premix_filter
from tenant_reels.render import build_filter


# --- sentence timing -----------------------------------------------------------

def test_timeline_pauses_and_tail():
    timings, total = editcore.build_sentence_timeline([2.0, 3.0, 1.0])
    assert [t["start"] for t in timings] == [0.0, 2.35, 5.7]
    assert timings[-1]["end"] == 6.7
    assert total == 6.7 + editcore.END_TAIL_S


def test_timeline_never_stretches_sentences_for_target():
    timings, total = editcore.build_sentence_timeline([2.0, 2.0], target_duration=12.0)
    assert [t["duration"] for t in timings] == [2.0, 2.0]      # windows untouched
    assert total == pytest.approx(12.0)                        # extra went to pause + tail


def test_timeline_empty_raises():
    with pytest.raises(ValueError):
        editcore.build_sentence_timeline([])


def test_visual_durations_jcut_lands_in_pause():
    timings, total = editcore.build_sentence_timeline([3.0, 3.0, 3.0])
    durs = editcore.visual_scene_durations(timings, total)
    assert len(durs) == 3 and sum(durs) == pytest.approx(total)
    # scene 2 starts 0.25 s before sentence 2 is spoken, i.e. inside the pause
    assert durs[0] == pytest.approx(3.0 + editcore.SENTENCE_PAUSE_S - editcore.J_CUT_S)


# --- karaoke ASS ---------------------------------------------------------------

def test_karaoke_ass_windows_and_kf(tmp_path):
    sentences = ["One two three.", "Vier fünf sechs sieben."]
    timings, _ = editcore.build_sentence_timeline([2.0, 2.0])
    out = editcore.build_karaoke_ass(sentences, timings, tmp_path / "caps.ass")
    text = out.read_text(encoding="utf-8")
    assert editcore.ACCENT_ASS in text and "\\kf" in text
    events = editcore.parse_ass_events(out)
    assert len(events) == 2
    gate = editcore.gate_subtitle_sync(events, timings)
    assert gate["ok"], gate
    # word sweep durations (centiseconds) sum to the sentence window
    for line, t in zip((l for l in text.splitlines() if l.startswith("Dialogue:")), timings):
        total_cs = sum(int(x) for x in re.findall(r"\\kf(\d+)", line))
        assert total_cs == pytest.approx((t["end"] - t["start"]) * 100, abs=2)


def test_karaoke_ass_length_mismatch_raises(tmp_path):
    with pytest.raises(ValueError):
        editcore.build_karaoke_ass(["One."], [], tmp_path / "x.ass")


def test_subtitle_sync_gate_fails_on_shift(tmp_path):
    sentences = ["One two three."]
    timings, _ = editcore.build_sentence_timeline([2.0])
    out = editcore.build_karaoke_ass(sentences, timings, tmp_path / "caps.ass")
    events = editcore.parse_ass_events(out)
    events[0]["end"] += 1.0
    assert not editcore.gate_subtitle_sync(events, timings)["ok"]


# --- grade + render filter ------------------------------------------------------

def test_grade_chain_is_the_salomon_constant():
    assert editcore.GRADE_VF == ("eq=contrast=1.08:brightness=0.015:saturation=1.14,"
                                 "colorbalance=rs=0.05:gs=0.015:bs=-0.035:rh=0.04:gh=0.015:bh=-0.025,"
                                 "vignette=angle=PI/7")
    assert editcore.ACCENT == "0xE8B33C"


def test_build_filter_hard_cuts_grade_and_progress(tmp_path):
    tf = {}
    for k in ("hook", "label", "end"):
        p = tmp_path / f"{k}.txt"
        p.write_text("x", encoding="utf-8")
        tf[k] = p
    flt = build_filter(3, 30.0, tf, True)
    assert "xfade" not in flt and "zoompan" not in flt          # forbidden effects gone
    assert "concat=n=3" in flt                                  # hard cuts
    assert flt.count("vignette=angle=PI/7") == 3                # grade on EVERY scene
    assert "0xE8B33C" in flt                                    # accent progress bar


# --- audio premix ----------------------------------------------------------------

def test_premix_filter_is_sidechain_full_length_with_fadeout():
    fc = build_sidechain_premix_filter(40.0)
    assert "sidechaincompress" in fc                            # real ducking, keyed by the voice
    assert "loudnorm=I=-16:TP=-1.0" in fc                       # voice pre-normalised
    assert "afade=t=out:st=37.000:d=3.000" in fc                # music fade-out, last 3 s
    assert "apad=whole_dur=40.000" in fc                        # full-length audio


# --- gates ------------------------------------------------------------------------

def test_gate_audio_duration_match():
    assert editcore.gate_audio_duration_match(40.0, 40.2)["ok"]
    assert not editcore.gate_audio_duration_match(35.0, 40.0)["ok"]   # silent tail fails


def test_gate_motion_share_counts_and_duration():
    assert editcore.gate_motion_share(["video"] * 4 + ["image"], [8.0] * 5)["ok"]
    assert not editcore.gate_motion_share(["video", "image", "image", "image"], [10.0] * 4)["ok"]
    # duration share can fail even when the count share passes
    g = editcore.gate_motion_share(["video"] * 4 + ["image"], [1.0, 1.0, 1.0, 1.0, 30.0])
    assert not g["ok"]


def test_gate_motion_share_exempt_scenes():
    g = editcore.gate_motion_share(["video", "image"], [10.0, 10.0], exempt=[False, True])
    assert g["ok"]   # the exempt evidence/product scene leaves the shares


def test_gate_voice_music_ratio():
    assert editcore.gate_voice_music_ratio(-14.0, -24.0)["ok"]        # 10 dB >= 8 dB
    assert not editcore.gate_voice_music_ratio(-14.0, -18.0)["ok"]    # 4 dB < 8 dB
    assert not editcore.gate_voice_music_ratio(None, -20.0)["ok"]


def test_voice_music_windows_split():
    timings, total = editcore.build_sentence_timeline([3.0, 3.0])
    speech, music = editcore.voice_music_windows(timings, total)
    assert speech == [(0.0, 3.0), (3.35, 6.35)]
    assert music and music[-1][1] == pytest.approx(total - 0.1)       # tail is music-only


def test_gate_image_no_text():
    assert editcore.gate_image_no_text("", generated=True)["ok"]
    assert not editcore.gate_image_no_text("Disrmrmation Office", generated=True)["ok"]
    assert editcore.gate_image_no_text("Real shop sign", generated=False)["ok"]  # stock n/a
    assert editcore.ocr_words("ab abc abcd") == ["abcd"]              # >= 4 letters only


def test_label_guard_untouched_by_editcore():
    # The LABEL_GUARD (render.verify_label) is a separate guard for the
    # burned-in AI notice; the edit-core module must not redefine it.
    assert not hasattr(editcore, "verify_label")
