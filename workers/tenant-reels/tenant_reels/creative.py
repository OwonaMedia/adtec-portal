"""Kreativ-Stufe der Mandanten-Reels (Firmin 24.12.2026: "Der Cutter soll
viel kreativer werden - Bauchbinden, Effekte, Blenden, Color Grading in
allen Reels, nur Clips hintereinander ist zu langweilig").

Geteilter Code fuer ALLE Mandanten (ADTEC + NHY + Demo). Diese Stufe sitzt
im Worker zwischen Regie (director.py) und Render und leitet aus dem
Schnitt-/Regie-Plan einen deterministischen Kreativ-Plan ab - KEINE
Zufalls-Effekte, zwei Laeufe mit gleichem Plan erzeugen dasselbe Reel:

* Uebergaenge je Szenengrenze:
  - innerhalb eines gesprochenen Satzes (Szenen teilen sich einen Satz):
    harter Schnitt - ein Schnitt mitten im Satz muss unsichtbar bleiben;
  - am Satzwechsel: weiche Blende aus einer festen Rotation
    (fade / dissolve / wipeleft / slideright / slideleft / wiperight,
    fadewhite nur sparsam an jeder 6. Satzgrenze);
  - am Themenwechsel (neues Job-Keyword beginnt einen Satz, aus dem
    Regie-/Job-Plan): markanter Dip-to-Black (fadeblack).
  Zu kurze Szenen (< 2,5x Blenden-Dauer) fallen ehrlich auf den harten
  Schnitt zurueck; der Rueckfall steht mit Grund im Plan/Report.
* Color Grading: der benannte Look "Salomon Warm Documentary" (dieselbe
  dokumentierte Filterkette wie bei NDASI/OM Promo) inkl. dezenter
  Vignette, auf jeder Szene. Je Mandant gleich, weil geteilter Code.
* Themen-Bauchbinde: animiert (Slide-in von links 0,35 s, Ein-/Ausblenden)
  am Reel-Anfang (die vorhandene Hook-Einblendung WIRD zur
  Eroeffnungs-Bauchbinde: gleicher Text, gleiches Zeitfenster 0-4,2 s,
  gleiche Hoehe h*0.62 - plus Platte und Animation, nichts wird entfernt)
  und an jedem Themenwechsel (Keyword als Titel, Markenname als
  Kontext-Zeile in der Haus-Akzentfarbe). Untertitel-Zone bleibt frei:
  die Bauchbinde endet bei h*0.62 wie der bisherige Hook, weit oberhalb
  der Bildunterkante; Bauchbinden im Endkarten-Fenster (letzte 3 s)
  werden nicht gesetzt, sondern als nicht angewendet im Report vermerkt.

Harte Regeln bleiben unveraendert: Die Gesamtlaenge bleibt exakt
(Szenen-Dauern kompensieren die Blenden-Summe wie bisher der feste
XFADE), die Kreativ-Stufe aendert keine Szenen-Auswahl, keine
Untertitel/Captions, keine Gates (Cutter-Deckel 5 s, LABEL_GUARD,
Branding, Regie-Pruefung, Test-Modus). Sprecher-/Green-Screen-Szenen
gibt es im Mandanten-Pfad nicht (nur Stock-/Eigen-Material), darum ist
die Green-Screen-Ausnahme hier nicht anwendbar; sobald ein Mandant
Sprecher-Szenen bekommt, muss der Plan sie ausnehmen.

Der Plan landet als report["creative"] im Job-Report (Muster der
anderen Systeme, Konzept ~/workspace/video-cutter/kreativ-konzept-
2026-12-24.md Abschnitt 2).
"""
from __future__ import annotations

import re
import unicodedata
from typing import Dict, List, Optional, Sequence, Tuple

GRADE_NAME = "Salomon Warm Documentary"
GRADE_VF = ("eq=contrast=1.08:brightness=0.015:saturation=1.14,"
            "colorbalance=rs=0.05:gs=0.015:bs=-0.035:rh=0.04:gh=0.015:bh=-0.025,"
            "vignette=angle=PI/7")
ACCENT = "0xE8B33C"   # Haus-Akzent (Konzept: Kontext-Zeile der Bauchbinde)

FADE_S = 0.30          # Satzwechsel-Blende
DIP_S = 0.45           # Themenwechsel (Dip-to-Black)
WHITE_S = 0.35         # fadewhite, nur sparsam
MIN_SCENE_FACTOR = 2.5  # Blende braucht Szenen >= 2,5x ihrer Dauer
MIN_BLEND_S = 0.12
LT_SECTION_DUR_S = 2.8
LT_SLIDE_S = 0.35
ENDCARD_GUARD_S = 3.0  # keine Bauchbinde im Endkarten-Fenster (LABEL_SECONDS)

# Deterministische Rotation an Satzwechseln (Index = laufende Nummer der
# Satzgrenze). fadewhite steht nur an Position 5 -> sparsam.
SENTENCE_ROTATION = ("fade", "dissolve", "wipeleft", "fade",
                     "slideright", "fadewhite", "slideleft", "fade",
                     "wiperight", "dissolve")
_ROTATION_DUR = {"fadewhite": WHITE_S}

_SENTENCE_SPLIT = re.compile(r"(?<=[.!?…])\s+")


def split_sentences(text: str) -> List[str]:
    """Gesprochenen Text in Saetze teilen (Satzzeichen + Leerzeichen).
    Leerzeichen-normalisiert; ohne Satzzeichen ist der ganze Text ein Satz."""
    t = " ".join(str(text or "").split())
    if not t:
        return []
    return [s for s in _SENTENCE_SPLIT.split(t) if s.strip()]


def sentence_owners(n_scenes: int, total_s: float, sentences: Sequence[str]) -> List[int]:
    """Welche Szene spricht welchen Satz: Zeichen-Anteil der Saetze auf die
    Zeitachse gelegt, Szenen-Mitte entscheidet. Deterministisch, ohne
    Zufall. Ohne Saetze gehoert jede Szene sich selbst (Index = Satz)."""
    if n_scenes <= 0:
        return []
    if not sentences:
        return list(range(n_scenes))
    total_chars = sum(len(s) for s in sentences) or 1
    bounds: List[float] = []
    acc = 0.0
    for s in sentences:
        acc += len(s) / total_chars * float(total_s)
        bounds.append(acc)
    owners: List[int] = []
    d = float(total_s) / n_scenes if total_s > 0 else 0.0
    for i in range(n_scenes):
        mid = (i + 0.5) * d
        owner = next((k for k, b in enumerate(bounds) if mid < b), len(sentences) - 1)
        owners.append(owner)
    return owners


def _norm(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", str(text or ""))
    return "".join(c for c in decomposed if not unicodedata.combining(c)).lower()


def section_sentences(sentences: Sequence[str], keywords: Sequence[str]) -> Dict[int, str]:
    """Themenwechsel aus dem Regie-/Job-Plan: Ein Satz beginnt einen neuen
    Abschnitt, wenn er ein Job-Keyword enthaelt, das in keinem frueheren
    Satz vorkam. Rueckgabe: Satz-Index -> Abschnitts-Titel (das Keyword,
    wie im Job geschrieben). Der erste Satz ist nie ein Wechsel (dort
    steht die Eroeffnungs-Bauchbinde/Hook)."""
    kws = [str(k).strip() for k in (keywords or []) if str(k).strip()]
    if not kws or not sentences:
        return {}
    seen: set = set()
    out: Dict[int, str] = {}
    for idx, sent in enumerate(sentences):
        ns = _norm(sent)
        fresh = [k for k in kws if _norm(k) not in seen and _norm(k) in ns]
        for k in kws:
            if _norm(k) in ns:
                seen.add(_norm(k))
        if fresh and idx > 0:
            out[idx] = fresh[0]
    return out


def build_creative_plan(n_scenes: int, total_s: float, script: str,
                        keywords: Sequence[str], *, title: str = "",
                        subtitle: str = "") -> Dict:
    """Deterministischer Kreativ-Plan fuer ein Reel gleich langer Szenen
    (Mandanten-Vertrag: scene_durations sind alle gleich). `script` ist der
    gesprochene Text, `keywords` die Themen-Begriffe des Jobs (Regie-Plan).
    Die Rueckgabe steuert render.render(creative=...) und landet -
    angereichert um die applied-Flags - als report["creative"] im Report.
    """
    n = max(0, int(n_scenes))
    total = float(total_s or 0)
    sentences = split_sentences(script)
    owners = sentence_owners(n, total, sentences)
    sections = section_sentences(sentences, keywords)
    # Erste Szene, deren Satz einen neuen Abschnitt beginnt.
    section_scenes: Dict[int, str] = {}
    for i in range(1, n):
        if owners[i] != owners[i - 1] and owners[i] in sections:
            section_scenes.setdefault(i, sections[owners[i]])

    transitions: List[Dict] = []
    sentence_boundary = 0
    for i in range(n - 1):
        if owners[i] == owners[i + 1]:
            t_type, t_dur, reason = "hard", 0.0, "same_sentence"
        elif (i + 1) in section_scenes:
            t_type, t_dur, reason = "fadeblack", DIP_S, "section_change"
        else:
            t_type = SENTENCE_ROTATION[sentence_boundary % len(SENTENCE_ROTATION)]
            sentence_boundary += 1
            t_dur, reason = _ROTATION_DUR.get(t_type, FADE_S), "sentence_change"
        transitions.append({"boundary": i, "type": t_type,
                            "duration_s": round(float(t_dur), 3), "reason": reason})

    # Szenen-Dauer im Kreativ-Graph: Blenden-Summe wird kompensiert, damit
    # die Gesamtlaenge exakt `total` bleibt (wie bisher der feste XFADE).
    sum_t = sum(t["duration_s"] for t in transitions)
    d = (total + sum_t) / n if n else 0.0
    applied: List[Dict] = []
    for t in transitions:
        t_dur = float(t["duration_s"])
        if t_dur > 0:
            cap = d / MIN_SCENE_FACTOR
            t_dur = round(min(t_dur, cap), 3)
            if t_dur < MIN_BLEND_S:
                applied.append({"boundary": t["boundary"], "type": "hard",
                                "duration_s": 0.0, "reason": "scene_too_short",
                                "planned_type": t["type"], "applied": True})
                continue
            t = {**t, "duration_s": t_dur}
        applied.append({**t, "applied": True})
    transitions = applied
    sum_t = sum(t["duration_s"] for t in transitions)
    d = (total + sum_t) / n if n else 0.0

    lower_thirds: List[Dict] = []
    if str(title or "").strip():
        lower_thirds.append({"kind": "hook", "start_s": 0.0, "dur_s": 4.2,
                             "title": str(title).strip(),
                             "subtitle": str(subtitle or "").strip(),
                             "applied": True,
                             "note": "Eroeffnungs-Bauchbinde = vorhandene Hook-Einblendung "
                                     "(gleicher Text/Zeitraum/Ort, plus Platte + Slide-in)"})
    for idx in sorted(section_scenes):
        start = round(idx * d, 3)
        # Die Bauchbinde endet vor dem Endkarten-Fenster: lieber kuerzer
        # zeigen als in die Endkarte laufen; bleibt < 1,2 s, wird sie
        # ehrlich als nicht angewendet vermerkt statt still weggelassen.
        room = total - ENDCARD_GUARD_S - start
        entry = {"kind": "section", "start_s": start,
                 "dur_s": round(min(LT_SECTION_DUR_S, room), 3),
                 "title": section_scenes[idx],
                 "subtitle": str(subtitle or "").strip(), "applied": True}
        if room < 1.2:
            entry["applied"] = False
            entry["reason"] = "endcard_window"
        lower_thirds.append(entry)

    return {"version": 1,
            "transitions": transitions,
            "lower_thirds": lower_thirds,
            "grade": {"name": GRADE_NAME, "vf": GRADE_VF, "applied": True},
            "image_motion": {"type": "pan", "applied": True,
                             "note": "Langsamer Horizontal-Pan je Szene (Bestand, "
                                     "gilt fuer Clips und Bilder)"},
            "scene_duration_s": round(d, 3),
            "owners": owners}


def xfade_name(plan_type: str) -> Optional[str]:
    """Plan-Typ -> ffmpeg-xfade-Name; None = harter Schnitt (concat)."""
    if plan_type == "hard":
        return None
    return str(plan_type)
