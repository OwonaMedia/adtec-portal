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
