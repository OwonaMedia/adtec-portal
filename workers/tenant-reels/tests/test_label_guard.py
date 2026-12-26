"""LABEL_GUARD OCR robustness (fix for the tenant false negative, job b25ec731, 2026-12-12).

Pure unit tests for the matching helpers in render.py - no ffmpeg/tesseract needed.
The real-video regression lives in the rollout evidence, not in CI: the failed job's
video is a production artefact and cannot be committed.
"""
from tenant_reels.render import _count_hits, _label_words, _normalize, _ocr_lang

FR_GENERIC = "Voix générée par IA"
FR_IMAGES = "Contenu généré par IA (images et musique)"
EN_GENERIC = "AI-generated voice"
EN_IMAGES = "AI-generated content (images and music)"


def threshold(words):
    return max(1, len(words) // 2)


def test_normalize_strips_accents_and_lowercases():
    assert _normalize("Générée") == "generee"
    assert _normalize("Voix Générée PAR IA") == "voix generee par ia"
    assert _normalize("AI-generated Voice") == "ai-generated voice"


def test_label_words_all_four_labels():
    assert _label_words(FR_GENERIC) == ["voix", "generee"]
    assert _label_words(FR_IMAGES) == ["contenu", "genere", "images", "musique"]
    # Hyphenated compounds also contribute their parts: OCR splits 'AI-generated'
    # into 'ai generated', so the joined form alone would never match.
    assert _label_words(EN_GENERIC) == ["ai-generated", "generated", "voice"]
    assert _label_words(EN_IMAGES) == ["ai-generated", "generated", "content", "images", "music"]


def test_hyphen_split_ocr_matches():
    words = _label_words(EN_GENERIC)
    assert _count_hits(words, "ai generated voice") >= threshold(words)
    assert _count_hits(words, "AI-generated voice") >= threshold(words)


def test_noisy_endframe_ocr_of_failed_job_now_matches():
    # OCR debris of the real b25ec731 end frame (bright paving texture through the 60 % plate):
    # 'générée' lost its accents and 'voix' was shredded - 'generee' survived as one token.
    words = _label_words(FR_GENERIC)
    debris = "Mesh olx generee par A Geb tes\nVoi"
    assert _count_hits(words, debris) == 1
    assert _count_hits(words, debris) >= threshold(words)


def test_accented_ocr_also_matches():
    words = _label_words(FR_GENERIC)
    assert _count_hits(words, "Voix générée par IA") == 2


def test_missing_label_still_fails():
    # A picture without the notice must keep failing: no label word in the OCR text -> 0 hits.
    for label in (FR_GENERIC, FR_IMAGES, EN_GENERIC, EN_IMAGES):
        words = _label_words(label)
        assert _count_hits(words, "Pflastersteine Baustelle Beton Kies") == 0
        assert _count_hits(words, "") == 0


def test_ocr_lang_selection():
    assert _ocr_lang(FR_GENERIC, available=["eng", "fra", "osd"]) == "fra+eng"
    assert _ocr_lang(FR_IMAGES, available=["eng", "fra"]) == "fra+eng"
    # Server reality today: no fra data installed -> eng + normalisation carries the match.
    assert _ocr_lang(FR_GENERIC, available=["eng", "osd"]) == "eng"
    assert _ocr_lang(EN_GENERIC, available=["eng", "fra"]) == "eng"
    assert _ocr_lang(EN_IMAGES, available=["eng", "fra"]) == "eng"


# --- Bright-scene measurement variants (2026-12-19) ---

import subprocess as _sp

from tenant_reels.render import OCR_VARIANTS, _best_hits, _run_ocr


def test_ocr_variants_cover_raw_and_enhanced():
    names = [n for n, _ in OCR_VARIANTS]
    assert names == ["raw2", "raw3", "enh3", "enh3_inv"]
    # Every variant crops exactly the label plate and scales; enhanced ones normalise.
    for _, vf in OCR_VARIANTS:
        assert "{plate}" in vf and "scale=" in vf
    assert "curves" in OCR_VARIANTS[2][1]
    assert "negate" in OCR_VARIANTS[3][1]


def test_run_ocr_timeout_is_no_reading_not_crash():
    def boom(*a, **k):
        raise _sp.TimeoutExpired(cmd="tesseract", timeout=60)
    assert _run_ocr("x.png", "eng", runner=boom) is None

    class R:
        stdout = "Voix generee par IA"
    assert _run_ocr("x.png", "eng", runner=lambda *a, **k: R()) == "Voix generee par IA"


def test_best_hits_takes_best_variant_and_stays_fail_closed():
    words = _label_words(FR_GENERIC)
    # Raw reading shredded by bright texture, enhanced reading intact -> best counts.
    assert _best_hits(words, ["Mesh olx par A", "Voix generee par IA"]) == 2
    # No variant read anything -> 0 (missing notice still fails the guard).
    assert _best_hits(words, [None, None]) == 0
    assert _best_hits(words, ["Pflastersteine Baustelle", "Beton Kies"]) == 0
    assert _best_hits(words, []) == 0


# --- OCR timeouts under load (2026-12-26): a reading that never happened must
# not be scored as "notice absent". Beleg: NHY catch-up night 2026-12-25/26 -
# every variant step took ~62 s (the 60 s timeout), the two surviving jobs
# passed only on the last variant, five jobs failed with the notice visibly
# burned in. ---

from pathlib import Path as _Path

from tenant_reels.render import (
    OCR_RETRY_TIMEOUT_S,
    OCR_TIMEOUT_S,
    _all_no_reading,
    _ocr_frame,
)


class _R:
    def __init__(self, stdout):
        self.stdout = stdout


def _no_crop(fr, vfilter, crop):
    _Path(crop).write_bytes(b"")


def test_run_ocr_uses_generous_default_timeout():
    seen = {}

    def runner(cmd, **kw):
        seen.update(kw)
        return _R("Voix generee par IA")

    assert _run_ocr("x.png", "eng", runner=runner) == "Voix generee par IA"
    assert seen["timeout"] == OCR_TIMEOUT_S
    assert OCR_TIMEOUT_S > 60  # the old 60 s budget is what starved the readings
    assert OCR_RETRY_TIMEOUT_S > OCR_TIMEOUT_S


def test_all_no_reading_detection():
    assert _all_no_reading([None, None]) is True
    assert _all_no_reading([None, ""]) is False  # an empty reading IS a reading
    assert _all_no_reading(["Voix"]) is False
    assert _all_no_reading([]) is False


def test_ocr_frame_retries_once_when_every_reading_times_out(tmp_path):
    words = _label_words(FR_GENERIC)
    calls = []

    def runner(cmd, **kw):
        calls.append(kw["timeout"])
        if kw["timeout"] < OCR_RETRY_TIMEOUT_S:
            raise _sp.TimeoutExpired(cmd="tesseract", timeout=kw["timeout"])
        return _R("Voix generee par IA")

    frame = _ocr_frame(tmp_path / "f.png", "start", words, "eng", tmp_path,
                       runner=runner, cropper=_no_crop)
    # First pass: all four variants timed out -> one retry pass, whose first
    # reading already meets the threshold (early exit).
    assert frame["attempts"] == 2
    assert frame["words_found"] == 2
    assert calls == [OCR_TIMEOUT_S] * 4 + [OCR_RETRY_TIMEOUT_S]


def test_ocr_frame_missing_notice_fails_without_retry(tmp_path):
    # Negativprobe: the notice is NOT in the picture. The readings succeed and
    # score 0 - no retry, no pass. The gate stays exactly as hard as before.
    words = _label_words(FR_GENERIC)
    calls = []

    def runner(cmd, **kw):
        calls.append(kw["timeout"])
        return _R("Pflastersteine Baustelle Beton Kies")

    frame = _ocr_frame(tmp_path / "f.png", "start", words, "eng", tmp_path,
                       runner=runner, cropper=_no_crop)
    assert frame["attempts"] == 1
    assert frame["words_found"] == 0
    assert len(calls) == 4  # all variants measured, none reached the threshold


def test_ocr_frame_stays_fail_closed_when_retry_also_times_out(tmp_path):
    words = _label_words(EN_GENERIC)

    def runner(cmd, **kw):
        raise _sp.TimeoutExpired(cmd="tesseract", timeout=kw["timeout"])

    frame = _ocr_frame(tmp_path / "f.png", "end", words, "eng", tmp_path,
                       runner=runner, cropper=_no_crop)
    assert frame["attempts"] == 2
    assert frame["words_found"] == 0
    assert set(frame["variants"].values()) == {"no_reading"}


def test_ocr_frame_early_exit_on_first_good_reading(tmp_path):
    words = _label_words(EN_GENERIC)
    calls = []

    def runner(cmd, **kw):
        calls.append(1)
        return _R("AI generated voice")

    frame = _ocr_frame(tmp_path / "f.png", "start", words, "eng", tmp_path,
                       runner=runner, cropper=_no_crop)
    assert frame["attempts"] == 1
    assert frame["words_found"] >= threshold(words)
    assert len(calls) == 1  # no further variants once the threshold is met
