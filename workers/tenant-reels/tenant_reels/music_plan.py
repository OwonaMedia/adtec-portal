"""Genre/mood/tempo/seed rotation for owona-music, same idea as NDASI/OM (no stock tracks).

owona-music templates currently ignore client tempo and mood; we still send and record them.
Variety that actually changes the render is genre + a unique seed (without a seed the service
renders the same file). History is per tenant, never shared with NDASI/OM.
"""
from __future__ import annotations

import json
import os
import random
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

GENRES = ("afrobeats", "amapiano", "hiphop")
MOODS = ("upbeat", "warm", "calm", "driving")
DEFAULT_RECENT_N = 10
GENRE_WINDOW = 7
GENRE_MAX = 2


def tempo_for_genre(genre: str, duration_s: int) -> int:
    """BiBi-grid BPM (the server applies its pattern BPM anyway)."""
    g = (genre or "").lower()
    if g.startswith("afro"):
        return 108 if duration_s <= 20 else 104
    if g == "amapiano":
        return 113
    return 92


def variant_id(genre: str, seed: int, mood: str, tempo: int) -> str:
    return f"{genre}:{int(seed)}:{mood}:{int(tempo)}"


@dataclass
class MusicPlan:
    genre: str
    seed: int
    mood: str
    tempo: int
    variant_id: str
    reason: str

    def as_dict(self) -> Dict[str, Any]:
        return asdict(self)


def _load(path: Path) -> List[Dict[str, Any]]:
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
        return raw if isinstance(raw, list) else raw.get("items") or []
    except Exception:
        return []


def _write(path: Path, items: List[Dict[str, Any]]) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(items[-400:], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def choose_music_plan(
    history_path: Path,
    *,
    duration_s: int,
    genres: Sequence[str] = GENRES,
    moods: Sequence[str] = MOODS,
    recent_n: int = DEFAULT_RECENT_N,
    forced_genre: str = "",
    forced_mood: str = "",
    rng: Optional[random.Random] = None,
) -> MusicPlan:
    """Pick a plan that is not in the last `recent_n` variants, not the same genre twice in a row,
    and not more than GENRE_MAX times in the last GENRE_WINDOW posts when enough genres exist."""
    rng = rng or random.Random()
    hist = _load(history_path)
    recent = hist[-max(1, recent_n):] if hist else []
    recent_ids = {x.get("variant_id") for x in recent}
    last_genre = (hist[-1].get("genre") if hist else "") or ""
    last_mood = (hist[-1].get("mood") if hist else "") or ""
    # The new pick completes the window, so only the previous GENRE_WINDOW - 1 posts count.
    window = hist[-(GENRE_WINDOW - 1):]
    counts: Dict[str, int] = {}
    for item in window:
        g = str(item.get("genre") or "")
        counts[g] = counts.get(g, 0) + 1
    cap = max(GENRE_MAX, (GENRE_WINDOW + max(1, len(genres)) - 1) // max(1, len(genres)))
    cands = [g for g in genres if g]
    reason = "rotate"
    if forced_genre and forced_genre in cands:
        genre = forced_genre
        reason = "forced_genre"
    else:
        def age(g: str) -> int:
            for back, item in enumerate(reversed(hist)):
                if item.get("genre") == g:
                    return back
            return 10_000

        pool = [g for g in cands if g != last_genre] or list(cands)
        if len(cands) >= 3:
            cooled = [g for g in pool if counts.get(g, 0) < cap]
            if cooled:
                pool = cooled
        pool.sort(key=lambda g: (-age(g), rng.random()))
        top = pool[: max(1, min(2, len(pool)))]
        genre = rng.choice(top)
    tempo = tempo_for_genre(genre, duration_s)
    mood_pool = [m for m in moods if m and m != last_mood] or list(moods)
    if forced_mood and forced_mood in moods:
        mood_pool = [forced_mood]
        reason = reason + "+forced_mood"
    for _ in range(200):
        seed = rng.randint(1000, 999_999)
        mood = rng.choice(mood_pool)
        vid = variant_id(genre, seed, mood, tempo)
        if vid not in recent_ids:
            return MusicPlan(genre, seed, mood, tempo, vid, reason)
    seed = int(time.time()) % 999_000 + 1000
    mood = mood_pool[0]
    return MusicPlan(genre, seed, mood, tempo, variant_id(genre, seed, mood, tempo), reason + "+fallback")


def record_music_plan(history_path: Path, plan: MusicPlan, *, extra: Optional[Dict[str, Any]] = None) -> None:
    items = _load(history_path)
    entry = {**plan.as_dict(), "ts": time.strftime("%Y-%m-%dT%H:%M:%S%z"), **(extra or {})}
    items.append(entry)
    _write(history_path, items)
