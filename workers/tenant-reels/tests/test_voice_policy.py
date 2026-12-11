import pytest
from tenant_reels.voice_policy import GENERIC, decide_voice, label_kind, label_text, platform_flags


@pytest.mark.parametrize("author,lang", [
    ("Salomon Owona", "en"),
    ("  salomon   OWONA ", "en"),
    ("Salomon Owona", "fr"),
    ("Salomon Owona", "de"),
    ("Salomon Owona", ""),
    ("Salomon Owona", "en-US"),
    ("Salomon Firmin Owona", "en"),
    ("Etuge Lovert", "en"),
    ("Etuge Lovert", "fr"),
    ("Ronald Akwo Ghong", "en"),
    ("Ronald Akwo Ghong", "fr"),
    ("Salomon Owona & Ronald Akwo Ghong", "en"),
    ("", "en"),
    (None, None),
    ("Someone Else", "en"),
])
def test_mode_always_generic(author, lang):
    # Kein Klon mehr (entfernt 11.12.2026): Jede Stimme ist eine neutrale KI-Stimme.
    assert decide_voice(author, lang).mode == GENERIC


def test_labels_truthful():
    g = decide_voice("Salomon Owona", "en")
    assert label_kind(g, True) == "generic_voice"
    assert label_kind(g, False) == "images_only"
    assert label_text("generic_voice", "fr").startswith("Voix")
    assert "clone" not in label_text("generic_voice", "en").lower()


def test_platform_flags_always_set():
    assert platform_flags() == {"is_ai_generated": True, "containsSyntheticMedia": True}
