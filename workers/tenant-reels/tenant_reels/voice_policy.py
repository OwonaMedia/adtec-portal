"""Hard voice rule (Firmin's decision + LEGAL-DE-CM §5).

Kein Stimmklon mehr (entfernt 11.12.2026): Der Klon-Modus ist tot. Der Worker
hat den Klon nie selbst gesprochen – _clone hat NDASIs reels.synthesize_voice
aufgerufen, das seit den NDASI-PRs #1/#2 nur generische KI-Stimmen spricht
(EN Kokoro, FR Piper). Trotzdem stand in Caption und eingebranntem Hinweis
„Voice clone of Salomon Owona" (Beleg: Tenant-Reel 11.12.2026, Tonspur Kokoro
af_heart, Label "clone"). Jede Zeile spricht jetzt eine neutrale KI-Stimme:
EN Kokoro am_michael (Apache 2.0), FR Piper fr_FR-upmc-medium, Sprecher
pierre (CC BY-SA 4.0). Es gibt überhaupt keinen Klon mehr – auch nicht von
den Geschäftsführern. The AI notice is always shown and is_ai_generated /
containsSyntheticMedia are always set.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

GENERIC = "generic_ai"


@dataclass(frozen=True)
class VoiceDecision:
    mode: str       # generic_ai (einziger Modus)
    lang: str       # en | fr
    reason: str


def decide_voice(_author: Optional[str], lang: Optional[str]) -> VoiceDecision:
    l = (lang or "").strip().lower()
    return VoiceDecision(GENERIC, l or "en", "no clone: neutral AI voice for every author")


LABELS = {
    "generic_voice": {"en": "AI-generated voice", "fr": "Voix générée par IA"},
    "images_only": {"en": "AI-generated content (images and music)", "fr": "Contenu généré par IA (images et musique)"},
}


def label_kind(decision: VoiceDecision, voice_used: bool) -> str:
    """The label must be truthful: it names the voice that really spoke."""
    if not voice_used:
        return "images_only"
    return "generic_voice"


def label_text(kind: str, lang: str) -> str:
    t = LABELS[kind]
    return t.get((lang or "en").lower()[:2], t["en"])


def platform_flags() -> dict:
    """Always on: Instagram/Facebook is_ai_generated, YouTube containsSyntheticMedia."""
    return {"is_ai_generated": True, "containsSyntheticMedia": True}
