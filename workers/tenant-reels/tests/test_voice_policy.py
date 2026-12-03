import pytest
from tenant_reels.voice_policy import CLONE, GENERIC, decide_voice, label_kind, label_text, platform_flags


@pytest.mark.parametrize("author,lang,mode", [
    ("Salomon Owona", "en", CLONE),
    ("  salomon   OWONA ", "en", CLONE),
    ("Salomon Owona", "fr", GENERIC),
    ("Salomon Owona", "de", GENERIC),
    ("Salomon Owona", "", GENERIC),
    ("Salomon Owona", "en-US", GENERIC),       # strict: exactly "en"
    ("Salomon Firmin Owona", "en", GENERIC),   # only the public name
    ("Etuge Lovert", "en", GENERIC),
    ("Etuge Lovert", "fr", GENERIC),
    ("Ronald Akwo Ghong", "en", GENERIC),
    ("Ronald Akwo Ghong", "fr", GENERIC),
    ("Salomon Owona & Ronald Akwo Ghong", "en", GENERIC),
    ("", "en", GENERIC),
    (None, None, GENERIC),
    ("Someone Else", "en", GENERIC),
])
def test_mode(author, lang, mode):
    assert decide_voice(author, lang).mode == mode


def test_directors_never_cloned_any_language():
    for a in ("Etuge Lovert", "Ronald Akwo Ghong", "ETUGE LOVERT", "Dr. Ronald Akwo Ghong"):
        for l in ("en", "fr", "de", ""):
            assert not decide_voice(a, l).is_clone


def test_labels_truthful():
    c, g = decide_voice("Salomon Owona", "en"), decide_voice("Etuge Lovert", "fr")
    assert label_kind(c, True) == "clone" and "clone" in label_text("clone", "en").lower()
    assert label_kind(g, True) == "generic_voice"
    assert label_kind(c, False) == "images_only" and label_kind(g, False) == "images_only"
    assert label_text("generic_voice", "fr").startswith("Voix")


def test_platform_flags_always_set():
    assert platform_flags() == {"is_ai_generated": True, "containsSyntheticMedia": True}
