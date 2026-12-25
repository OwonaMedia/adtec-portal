"""Portal API client. Contract (docs/REELS.md in the portal follows later):
GET  {base}/api/reels/next          Authorization: Bearer <CRON_SECRET>  -> 200 job JSON | 204/404 no job
POST {base}/api/reels/:id/result    videoUrl, coverUrl, durationSeconds, status, externalIds, error (docs/REELS.md)
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Dict, Optional

from .config import Config


class PortalError(RuntimeError):
    status = None  # HTTP-Status, wenn die Ablehnung vom Portal kam (z. B. 409 = veralteter Claim)


class PortalClient:
    def __init__(self, cfg: Config, opener: Optional[Callable[..., Any]] = None, retries: int = 3, sleep=time.sleep):
        self.cfg, self.retries, self.sleep = cfg, retries, sleep
        self._open = opener or urllib.request.urlopen

    def _req(self, method: str, path: str, body: Optional[dict] = None):
        if not self.cfg.portal_base_url or not self.cfg.cron_secret:
            raise PortalError("PORTAL_BASE_URL / CRON_SECRET not configured")
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(
            self.cfg.portal_base_url + path, data=data, method=method,
            headers={"Authorization": f"Bearer {self.cfg.cron_secret}", "Accept": "application/json",
                     "Content-Type": "application/json", "User-Agent": "tenant-reels/0.1"})
        last: Exception = PortalError("no attempt")
        for i in range(self.retries):
            try:
                with self._open(req, timeout=self.cfg.http_timeout) as r:
                    return r.status, r.read()
            except urllib.error.HTTPError as e:
                if e.code in (204, 404):
                    return e.code, b""
                if e.code in (401, 403):
                    raise PortalError(f"portal auth rejected ({e.code})") from None
                last = PortalError(f"portal HTTP {e.code}")
                last.status = e.code
                if e.code < 500 and e.code != 429:
                    raise last from None
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                last = PortalError(f"portal unreachable ({type(e).__name__})")
            self.sleep(min(2 ** i, 8))
        raise last

    def claim(self) -> Dict[str, Any]:
        """GET /api/reels/next -> {"mode": disabled|test|live, "reel": dict|None}. 204/404/empty = no job."""
        status, raw = self._req("GET", "/api/reels/next")
        if status in (204, 404) or not raw.strip():
            return {"mode": "idle", "reel": None}
        try:
            d = json.loads(raw)
        except ValueError:
            raise PortalError("portal returned invalid JSON") from None
        if not isinstance(d, dict):
            return {"mode": "idle", "reel": None}
        mode = str(d.get("mode") or "test").lower()
        reel = d.get("reel") if isinstance(d.get("reel"), dict) else None
        if reel is not None and not reel.get("id"):
            reel = None
        if mode == "disabled":
            reel = None
        return {"mode": mode, "reel": reel}

    def next_job(self) -> Optional[Dict[str, Any]]:
        return self.claim()["reel"]

    def post_result(self, job_id: str, result: Dict[str, Any]) -> None:
        self._req("POST", f"/api/reels/{urllib.parse.quote(str(job_id), safe='')}/result", result)
