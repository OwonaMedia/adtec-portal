"""Regie-Station der Mandanten-Reels (Firmin 23.12.2026: "Regie und Cutter
bitte fuer alle Seiten und Systeme in allen Reels verwenden").

Bislang lief bei den Mandanten nur der Cutter (Szenen-Deckel 5 s, PR #92);
eine Regie gab es nur bei salomon.rocks. Diese Station sitzt im Worker
zwischen Szenen-Sammlung und Render und tut je Job:

1. Eingangs-Plausibilitaet: leerer Text, fehlende Themen-Begriffe oder ein
   duenner Pool werden als Befund festgehalten (kein stilles Weiterlaufen).
2. Shotlist je Szene: Bildziel (Rolle im Reel) + Clip-Auswahl mit Begruendung
   der Themen-/Stimmungs-Passung (thematisch / atmosphaerisch nach der
   Atmosphaeren-Regel vom 19.12.2026 / eigenes Mandanten-Material / KI).
3. Plan-Pruefung gegen die harten Regeln: Cutter-Deckel 5 s (sichtbare
   Szenenzeit), Branding-Vorgaben des Mandanten (aktiv -> Marke muss
   gesetzt sein; eine fehlende Website ist nur ein Befund, weil die
   Endkarte sie im bestehenden Vertrag optional zeigt), keine
   Clip-Wiederholung im Reel, soweit der Pool es hergibt. Korrigierbares wird an der Station korrigiert (Ersatz-Clip
   laden, Szenen aufstocken); ein Hart-Regel-Widerspruch, der sich nicht
   korrigieren laesst, stoppt den Job ehrlich (DirectionBlocked, fail-closed).
4. Musik-Brief an den Komponisten (owona-music): Genre-Regel, Stimmungs-Ziel,
   Tempo-Ziel, Dauer. Der bestehende Musik-Pfad (music.make_music) bekommt
   den Brief als Vorgabe; seine Rueckmeldung landet im direction_log.
5. Befunde gehen als Stations-Befund an Repair (C3-Bridge, geteiltes Modul
   repair_consult.py auf dem Server, eigenes Gedaechtnis tenant-<id>,
   Modus aus der Mandanten-Env: off | shadow | enforce; shadow blockiert
   nie, die lokalen Hart-Regeln bleiben davon unberuehrt).

Das direction_log wird je Job als direction_log.json in den Job-Ordner und
als "direction" in den Job-Report geschrieben. Das Portal-Ergebnis-Schema
bleibt unveraendert (portal_payload reicht das Log nicht weiter).
"""
from __future__ import annotations

import importlib.util
import os
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from . import media, render
from .config import Config
from .music_plan import tempo_for_genre

SIGNATURE = "direction_plan_implausible"
MAX_EXTRA_SCENES = 6   # Korrektur-Budget: hoechstens so viele Szenen stockt die Regie nach


class DirectionBlocked(RuntimeError):
    """Harter Regel-Widerspruch im Regie-Plan, der sich nicht korrigieren laesst.
    Das direction_log haengt als .log an der Ausnahme, damit der Worker es
    trotz des Stopps in den Job-Ordner schreiben kann."""

    log: Optional[Dict[str, Any]] = None


# ---------------------------------------------------------------- Plausibilitaet

def plausibility_findings(job: Dict[str, Any], scenes: Sequence[Path], report: Dict[str, Any]) -> List[Dict[str, str]]:
    """Eingangs-Pruefung nur des eigenen Bereichs (Regie): Was an diesem Job
    keinen Sinn ergibt, wird ein Befund statt still uebernommen zu werden."""
    findings: List[Dict[str, str]] = []
    text = " ".join(str(job.get(k) or "") for k in ("script", "hook", "title")).strip()
    if not text:
        findings.append({"code": "empty_text",
                         "detail": "Job hat weder Skript noch Hook noch Titel - die Regie hat kein Thema."})
    if not [k for k in (job.get("keywords") or []) if str(k).strip()] and not str(job.get("title") or "").strip():
        findings.append({"code": "no_topic_terms",
                         "detail": "Keine Keywords und kein Titel - Clip-Auswahl ohne Themen-Anker."})
    identities = {_identity(i, scenes, report) for i in range(len(scenes))}
    if scenes and len(identities) < 3:
        findings.append({"code": "thin_pool",
                         "detail": f"Nur {len(identities)} verschiedene Clip-Quellen fuer {len(scenes)} Szenen."})
    return findings


def _identity(i: int, scenes: Sequence[Path], report: Dict[str, Any]) -> str:
    clips = report.get("scene_clip") or []
    if i < len(clips) and clips[i]:
        return str(clips[i])
    return f"file:{scenes[i]}"


# ---------------------------------------------------------------------- Shotlist

_FIT = {
    "thematic": "Stock-Treffer zum Job-Thema (Pexels zuerst, Pixabay fuellt auf); "
                "Used-Rotation haelt den Clip ueber Laeufe hinweg frisch.",
    "atmospheric": "Stimmungs-Fuellung nach der Atmosphaeren-Regel (Firmin 19.12.2026): "
                   "Themen-Pool duenn, Stimmung schlaegt woertliche Themen-Uebereinstimmung.",
    "local": "Eigenes Material des Mandanten aus dem Asset-Verzeichnis.",
    "ai": "KI-generiertes Bild (FLUX), harte Kappe 1 je Reel.",
}


def _goal(i: int, n: int) -> str:
    if i == 0:
        return "Eroeffnung / Hook-Bild"
    if i == n - 1:
        return "Schlussbild vor der Endkarte"
    return "Themen-Illustration"


def build_shotlist(job: Dict[str, Any], cfg: Config, scenes: Sequence[Path],
                   report: Dict[str, Any]) -> List[Dict[str, Any]]:
    kinds = report.get("kinds") or []
    sources = report.get("scene_source") or []
    providers = report.get("scene_provider") or []
    clips = report.get("scene_clip") or []
    out: List[Dict[str, Any]] = []
    for i, p in enumerate(scenes):
        source = str(sources[i]) if i < len(sources) and sources[i] else "thematic"
        out.append({
            "index": i,
            "goal": _goal(i, len(scenes)),
            "file": Path(p).name,
            "kind": str(kinds[i]) if i < len(kinds) else "",
            "source": source,
            "provider": str(providers[i]) if i < len(providers) else "",
            "clip": str(clips[i]) if i < len(clips) else "",
            "fit": _FIT.get(source, _FIT["thematic"]),
        })
    return out


# ------------------------------------------------------------------- Musik-Brief

def build_music_brief(job: Dict[str, Any], cfg: Config, *, total_s: float,
                      shotlist: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    """Brief der Regie an den Komponisten (owona-music). Genre folgt der
    Mandanten-Regel (Lock) oder einem ausdruecklichen Job-Hinweis; ohne beides
    entscheidet die Rotation des Komponisten. Das Stimmungs-Ziel setzt die
    Regie: ueberwiegend atmosphaerische Bilder -> warm, sonst genre-typisch."""
    hint = str(job.get("music_genre") or job.get("genre") or "").strip().lower()
    if cfg.music_lock_genre and cfg.music_genre:
        genre, genre_source = cfg.music_genre.strip().lower(), "tenant_lock"
    elif hint in ("afrobeats", "amapiano", "hiphop"):
        genre, genre_source = hint, "job_hint"
    else:
        genre, genre_source = "", "composer_rotation"
    atmo = sum(1 for s in shotlist if s.get("source") == "atmospheric")
    if shotlist and atmo * 2 >= len(shotlist):
        mood = "warm"
    elif genre == "hiphop":
        mood = "driving"
    else:
        mood = "upbeat"
    tempo_genre = genre or cfg.music_genre or "afrobeats"
    return {
        "to": "owona-music (Komponist)",
        "tenant": cfg.tenant_id,
        "brand": cfg.brand_name,
        "language": str(job.get("lang") or "en").lower(),
        "genre": genre,
        "genre_source": genre_source,
        "mood": mood,
        "tempo": tempo_for_genre(tempo_genre, int(total_s) + 2),
        "duration_s": int(total_s) + 2,
        "voice_over": bool(str(job.get("script") or job.get("hook") or "").strip()),
        "note": "Stimmung und Genre-Vorgabe der Regie; der Komponist rendert aus echten "
                "Samples der owona-music-Bibliothek (kein Synth), Rotation/Seed wahrt Abwechslung.",
    }


# ------------------------------------------------------------------ Repair-Bridge

def _load_repair_consult():
    """Geteiltes Server-Modul laden (Import oder Server-Ablageort) - Muster
    der NDASI-C3-Andockung. Keine Kopie in diesem Repo."""
    try:
        import repair_consult

        return repair_consult
    except Exception:
        pass
    try:
        candidates = [
            str(os.getenv("REPAIR_CONSULT_PATH", "") or ""),
            "/opt/repair_consult.py",
            os.path.join(os.path.dirname(os.path.abspath(__file__)), "repair_consult.py"),
        ]
        for path in candidates:
            if not path or not os.path.isfile(path):
                continue
            spec = importlib.util.spec_from_file_location("repair_consult", path)
            if spec is None or spec.loader is None:
                continue
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            return mod
    except Exception:
        pass
    return None


def report_findings(cfg: Config, *, job_id: str, findings: Sequence[Dict[str, str]],
                    action: str = "report") -> Dict[str, Any]:
    """Stations-Befund an Repair (C3-Gedaechtnis tenant-<id>). Wirft nie:
    Ist das Modul nicht erreichbar, steht das ehrlich im Ergebnis - der
    Befund selbst liegt immer im direction_log des Jobs."""
    mode = str(getattr(cfg, "repair_consult_mode", "off") or "off").strip().lower()
    if mode not in ("shadow", "enforce"):
        return {"mode": mode, "status": "off", "ref": ""}
    try:
        mod = _load_repair_consult()
        if mod is None:
            raise RuntimeError("repair_consult module unavailable")
        ref = mod.get_memory(f"tenant-{cfg.tenant_id}").record_case(
            signature=SIGNATURE,
            job_id=str(job_id or "")[:80],
            stage="direction",
            action=action,
            action_source="director",
        )
        return {"mode": mode, "status": "reported", "ref": str(ref)}
    except Exception as e:  # noqa: BLE001 - die Meldung darf den Lauf nie kippen
        print(f"director: Repair-Befund nicht zustellbar ({type(e).__name__}: {e})", flush=True)
        return {"mode": mode, "status": "unavailable", "ref": ""}


# ------------------------------------------------------------------------ Regie

def direct(job: Dict[str, Any], cfg: Config, scenes: List[Path], report: Dict[str, Any], *,
           total_s: float, refetch_fn: Optional[Callable[[set, Path], Optional[Dict[str, Any]]]] = None,
           ) -> Tuple[List[Path], Dict[str, Any], Dict[str, Any]]:
    """Regie-Station: prueft und korrigiert den Szenen-Plan VOR dem Render.
    Rueckgabe (scenes, report, direction_log). refetch_fn(exclude, dest) laedt
    einen weiteren, noch nicht verwendeten Clip und liefert seine Meta
    {path, kind, source, provider, clip} oder None (Pool erschoepft).
    Hart-Regel-Widerspruch ohne Korrekturweg -> DirectionBlocked."""
    scenes = list(scenes)
    findings = plausibility_findings(job, scenes, report)
    corrections: List[Dict[str, Any]] = []
    dest_dir = Path(cfg.work_dir) / "jobs" / str(job.get("id") or "job") / "scenes"
    extra = 0

    def _refetch(exclude: set) -> Optional[Dict[str, Any]]:
        nonlocal extra
        if refetch_fn is None or extra >= MAX_EXTRA_SCENES:
            return None
        extra += 1
        return refetch_fn(exclude, dest_dir / f"scene_director_{extra}.mp4")

    def _apply(i: int, meta: Dict[str, Any]) -> None:
        scenes[i] = Path(meta["path"])
        for key, field in (("kinds", "kind"), ("scene_source", "source"),
                           ("scene_provider", "provider"), ("scene_clip", "clip")):
            lst = list(report.get(key) or [])
            while len(lst) <= i:
                lst.append("")
            lst[i] = str(meta.get(field) or "")
            report[key] = lst
        report["video"] = (report.get("kinds") or []).count("video")
        report["pixabay"] = (report.get("scene_provider") or []).count("pixabay_video")

    def _append(meta: Dict[str, Any]) -> None:
        scenes.append(Path(meta["path"]))
        for key, field in (("kinds", "kind"), ("scene_source", "source"),
                           ("scene_provider", "provider"), ("scene_clip", "clip")):
            lst = list(report.get(key) or [])
            lst.append(str(meta.get(field) or ""))
            report[key] = lst
        report["video"] = (report.get("kinds") or []).count("video")
        report["pixabay"] = (report.get("scene_provider") or []).count("pixabay_video")

    # --- Harte Regel 1: Cutter-Deckel (sichtbare Szenenzeit <= MAX_SCENE_SECONDS)
    def _cut() -> Dict[str, Any]:
        return render.cut_metrics(render.scene_durations(len(scenes), float(total_s)))

    cut = _cut()
    while not cut["cap_ok"]:
        meta = _refetch({_identity(i, scenes, report) for i in range(len(scenes))})
        if not meta:
            break
        _append(meta)
        corrections.append({"rule": "scene_cap", "action": "scene_added",
                            "detail": f"Szene {len(scenes)} nachgeladen ({meta.get('clip') or meta.get('source')}), "
                                      f"damit keine Szene laenger als {render.MAX_SCENE_SECONDS:.0f} s sichtbar ist."})
        cut = _cut()
    cutter_check = {"rule": "scene_cap_5s", "ok": bool(cut["cap_ok"]),
                    "longest_scene_s": cut["longest_scene_s"], "cuts_per_min": cut["cuts_per_min"],
                    "scenes": cut["scenes"], "cap_s": render.MAX_SCENE_SECONDS}
    if not cut["cap_ok"]:
        findings.append({"code": "scene_cap_violation",
                         "detail": f"Laengste sichtbare Szene {cut['longest_scene_s']} s > "
                                   f"{render.MAX_SCENE_SECONDS:.0f} s, Pool gibt keine weitere Szene her."})

    # --- Harte Regel 2: keine Clip-Wiederholung im Reel, soweit der Pool es hergibt
    seen: Dict[str, int] = {}
    unavoidable: List[Dict[str, Any]] = []
    for i in range(len(scenes)):
        ident = _identity(i, scenes, report)
        if ident not in seen:
            seen[ident] = i
            continue
        meta = _refetch(set(seen))
        if meta and _identity_new(meta) not in seen:
            _apply(i, meta)
            corrections.append({"rule": "no_repeat", "action": "scene_replaced", "index": i,
                                "detail": f"Doppelter Clip {ident} durch {meta.get('clip') or 'neuen Clip'} ersetzt."})
            seen[_identity(i, scenes, report)] = i
        else:
            unavoidable.append({"index": i, "clip": ident,
                                "reason": "Pool erschoepft - kein unverbrauchter Ersatz-Clip verfuegbar."})
    repetition_check = {"rule": "no_clip_repeat", "ok": not unavoidable, "unavoidable": unavoidable,
                        "distinct": len({_identity(i, scenes, report) for i in range(len(scenes))}),
                        "scenes": len(scenes)}
    if unavoidable:
        findings.append({"code": "clip_repeat_unavoidable",
                         "detail": f"{len(unavoidable)} Szene(n) wiederholen einen Clip, "
                                   "der Pool gab keinen Ersatz her."})

    # --- Harte Regel 3: Branding-Vorgaben des Mandanten. Hart ist nur die
    # Marke selbst (ohne sie ist das Branding sinnlos). Die Website ist im
    # bestehenden Vertrag optional (Endkarte zeigt dann nur die Marke) -
    # ihr Fehlen ist ein Befund an Repair, kein Block.
    if cfg.branding_enabled:
        missing = [name for name, val in (("brand_name", cfg.brand_name),)
                   if not str(val or "").strip()]
        branding_check = {"rule": "branding", "ok": not missing, "enabled": True,
                          "brand": cfg.brand_name, "site": cfg.site_url, "missing": missing}
        if missing:
            findings.append({"code": "branding_incomplete",
                             "detail": f"Branding aktiv, aber {', '.join(missing)} nicht gesetzt."})
        if not str(cfg.site_url or "").strip():
            findings.append({"code": "branding_site_missing",
                             "detail": "Branding aktiv, aber keine Website gesetzt - "
                                       "die Endkarte zeigt nur die Marke."})
    else:
        branding_check = {"rule": "branding", "ok": True, "enabled": False,
                          "note": "Branding aus (Mandanten-Einstellung) - Endkarte traegt Marke + Website."}

    shotlist = build_shotlist(job, cfg, scenes, report)
    brief = build_music_brief(job, cfg, total_s=total_s, shotlist=shotlist)
    blocked = [f for f in findings if f["code"] in ("scene_cap_violation", "branding_incomplete")]
    log: Dict[str, Any] = {
        "station": "director",
        "tenant": cfg.tenant_id,
        "job_id": job.get("id"),
        "topic_terms": [str(k) for k in (job.get("keywords") or []) if str(k).strip()],
        "title": str(job.get("title") or ""),
        "shotlist": shotlist,
        "checks": [cutter_check, repetition_check, branding_check],
        "corrections": corrections,
        "findings": findings,
        "music_brief": brief,
        "music_result": None,
    }
    if findings:
        log["repair"] = report_findings(cfg, job_id=str(job.get("id") or ""),
                                        findings=findings,
                                        action="blocked" if blocked else "report")
    if blocked:
        err = DirectionBlocked("DIRECTION_GUARD: " + "; ".join(f["detail"] for f in blocked))
        err.log = log
        raise err
    return scenes, report, log


def _identity_new(meta: Dict[str, Any]) -> str:
    if meta.get("clip"):
        return str(meta["clip"])
    return f"file:{meta.get('path')}"
