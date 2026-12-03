"""Hard voice rule (Firmin's decision + LEGAL-DE-CM §5).

clone_salomon (firmin_en_v3 via moss_onnx, consent-gated) ONLY if author == "Salomon Owona" AND lang == "en".
Everything else gets a neutral AI voice. The managing directors are never cloned. The job cannot force a mode.
The AI notice is always shown and is_ai_generated / containsSyntheticMedia are always set.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

CLONE_AUTHOR = "Salomon Owona"
CLONE_LANG = "en"
NEVER_CLONE = ("etuge lovert", "ronald akwo ghong")

CLONE = "clone_salomon"
GENERIC = "generic_ai"


def _norm(s: Optional[str]) -> str:
    return re.sub(r"\s+", " ", (s or "").strip()).casefold()


@dataclass(frozen=True)
class VoiceDecision:
    mode: str       # clone_salomon | generic_ai
    lang: str       # en | fr (anything else is treated as fr-neutral by the engines, never as clone)
    reason: str

    @property
    def is_clone(self) -> bool:
        return self.mode == CLONE


def decide_voice(author: Optional[str], lang: Optional[str]) -> VoiceDecision:
    a = _norm(author)
    l = (lang or "").strip().lower()
    if any(n in a for n in NEVER_CLONE):
        return VoiceDecision(GENERIC, l or "en", "managing director: never cloned")
    if a == _norm(CLONE_AUTHOR) and l == CLONE_LANG:
        return VoiceDecision(CLONE, CLONE_LANG, "author Salomon Owona + lang en")
    if a == _norm(CLONE_AUTHOR):
        return VoiceDecision(GENERIC, l or "en", f"Salomon Owona but lang '{l}' != en: neutral AI voice")
    return VoiceDecision(GENERIC, l or "en", "other author: neutral AI voice")


LABELS = {
    "clone": {"en": "AI voice (clone of Salomon Owona's voice)", "fr": "Voix IA (clone de la voix de Salomon Owona)"},
    "generic_voice": {"en": "AI-generated voice", "fr": "Voix générée par IA"},
    "images_only": {"en": "AI-generated content (images and music)", "fr": "Contenu généré par IA (images et musique)"},
}


def label_kind(decision: VoiceDecision, voice_used: bool) -> str:
    """The label must be truthful: clone label only when the clone really speaks."""
    if not voice_used:
        return "images_only"
    return "clone" if decision.is_clone else "generic_voice"


def label_text(kind: str, lang: str) -> str:
    t = LABELS[kind]
    return t.get((lang or "en").lower()[:2], t["en"])


def platform_flags() -> dict:
    """Always on: Instagram/Facebook is_ai_generated, YouTube containsSyntheticMedia."""
    return {"is_ai_generated": True, "containsSyntheticMedia": True}
