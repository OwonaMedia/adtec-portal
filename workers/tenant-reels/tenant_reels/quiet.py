"""Quiet-hours guard 00:30-07:00 Europe/Berlin and the slot clock (07:15 / 19:00)."""
from __future__ import annotations

from datetime import datetime, time
from typing import Optional
from zoneinfo import ZoneInfo

QUIET_START = time(0, 30)
QUIET_END = time(7, 0)
SLOTS = (time(7, 15), time(19, 0))


def _local(now: Optional[datetime], tz: str) -> datetime:
    z = ZoneInfo(tz)
    return datetime.now(z) if now is None else (now.astimezone(z) if now.tzinfo else now.replace(tzinfo=z))


def in_quiet_window(now: Optional[datetime] = None, tz: str = "Europe/Berlin") -> bool:
    t = _local(now, tz).time()
    return QUIET_START <= t < QUIET_END
