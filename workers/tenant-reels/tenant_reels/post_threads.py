"""Threads posting via the Threads API container flow (stdlib only).

Third channel next to the FB/IG and YouTube poster scripts in publish.py.
Active only when THREADS_USER_ID and THREADS_ACCESS_TOKEN are set for the
tenant - otherwise cleanly skipped, like the other channels (no FB token
-> SKIP_FB_IG, no YT token file -> SKIP_YOUTUBE).

Flow (Threads API, graph.threads.net/v1.0):
  1. POST /{user_id}/threads          media_type=VIDEO, video_url, text
                                      -> media container id
  2. GET  /{container_id}?fields=status,error_message
                                      -> poll until FINISHED
  3. POST /{user_id}/threads_publish  creation_id=<container id>
                                      -> published media id

HARD RULES (same spirit as hashtag_lookup): this function NEVER raises -
any failure lands in the result dict, so a Threads error can never stop
the other channels. The access token is only ever sent to the Threads
API; it is never logged and is scrubbed from error strings before they
are returned.
"""
from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request
from typing import Callable, Dict, Optional

GRAPH_BASE = "https://graph.threads.net/v1.0"
REQUEST_TIMEOUT_SECONDS = 30
POLL_INTERVAL_SECONDS = 5
POLL_MAX_ATTEMPTS = 12  # ~60 s of server-side video processing


def _open(req, opener, timeout):
    open_fn = opener or urllib.request.urlopen
    with open_fn(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _post_json(url: str, params: Dict, opener=None, timeout: float = REQUEST_TIMEOUT_SECONDS) -> Dict:
    body = urllib.parse.urlencode(params).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={"User-Agent": "tenant-reels-threads/1"})
    return _open(req, opener, timeout)


def _get_json(url: str, params: Dict, opener=None, timeout: float = REQUEST_TIMEOUT_SECONDS) -> Dict:
    full = f"{url}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(full, headers={"User-Agent": "tenant-reels-threads/1"})
    return _open(req, opener, timeout)


def _scrub(text: str, token: str) -> str:
    """Error strings must never carry the token (e.g. inside a failed URL)."""
    return text.replace(token, "***") if token else text


def post_threads(user_id: str, token: str, video_url: str, caption: str, *,
                 opener: Optional[Callable] = None, sleep: Optional[Callable] = None,
                 poll_interval: float = POLL_INTERVAL_SECONDS,
                 poll_attempts: int = POLL_MAX_ATTEMPTS) -> Dict:
    """Post one video to Threads.

    -> {"status": "posted", "threads_id": ...}
       {"status": "skipped", "reason": "threads_not_configured"|"no_video_url"}
       {"status": "error", "error": ...}
    Never raises.
    """
    if not (user_id and token):
        return {"status": "skipped", "reason": "threads_not_configured"}
    if not video_url:
        return {"status": "skipped", "reason": "no_video_url"}
    try:
        return _post(user_id, token, video_url, caption or "",
                     opener=opener, sleep=sleep or time.sleep,
                     poll_interval=poll_interval, poll_attempts=poll_attempts)
    except Exception as e:  # noqa: BLE001 - one channel must never break the others
        return {"status": "error", "error": _scrub(f"{type(e).__name__}: {str(e)[:200]}", token)}


def _post(user_id: str, token: str, video_url: str, caption: str, *,
          opener, sleep, poll_interval: float, poll_attempts: int) -> Dict:
    created = _post_json(f"{GRAPH_BASE}/{user_id}/threads",
                         {"media_type": "VIDEO", "video_url": video_url,
                          "text": caption, "access_token": token},
                         opener=opener)
    container_id = str(created.get("id") or "")
    if not container_id:
        return {"status": "error", "error": "threads_container_create_failed: no id in response"}

    status, detail = "", ""
    for attempt in range(max(1, poll_attempts)):
        if attempt:
            sleep(poll_interval)
        state = _get_json(f"{GRAPH_BASE}/{container_id}",
                          {"fields": "status,error_message", "access_token": token},
                          opener=opener)
        status = str(state.get("status") or "")
        if status == "FINISHED":
            break
        if status in ("ERROR", "EXPIRED"):
            detail = _scrub(str(state.get("error_message") or status), token)
            return {"status": "error", "error": f"threads_container_{status.lower()}: {detail}"[:300]}
    else:
        return {"status": "error", "error": f"threads_container_timeout: last status {status or 'unknown'}"}

    published = _post_json(f"{GRAPH_BASE}/{user_id}/threads_publish",
                           {"creation_id": container_id, "access_token": token},
                           opener=opener)
    media_id = str(published.get("id") or "")
    if not media_id:
        return {"status": "error", "error": "threads_publish_failed: no id in response"}
    return {"status": "posted", "threads_id": media_id}
