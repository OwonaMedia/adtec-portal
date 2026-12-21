"""Live hashtag lookup for the publish step (stdlib only).

The portal delivers finished per-platform captions. Just before posting,
this module may replace ONLY the hashtag line of a caption (the line that
consists solely of #-tokens) with a fresher, topic-matching set built from
live providers. Every other line - title, article/"Link in bio" line and
the AI notice - stays byte-identical.

Fallback order (documented, do not reorder silently):
  1. fresh cache entry (<= 24 h) - the cache only ever stores results of
     a previous LIVE lookup, so a cache hit is yesterday's live result,
     not a static list;
  2. live providers (YouTube Data API, optional IG hashtag search);
  3. the original caption unchanged (source="static").

Every result carries a "reason" next to the "source", so a run record
shows WHY a caption stayed static (no provider configured, provider
error, no candidates, all candidates filtered) instead of just THAT it
did. Provider errors are recorded by exception TYPE NAME ONLY - never by
message: provider URLs contain the API key, and an error string could
leak it into logs/results.

HARD RULE: any exception or timeout in a lookup/provider means "keep the
original caption" (source="static"). Posting must never fail because of
the hashtag lookup.
"""
from __future__ import annotations

import json
import re
import time
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Callable, Dict, Iterable, List, Optional, Sequence, Tuple

# Per-channel limits for the final hashtag set. YouTube gets "#shorts" on
# top of its limit, so a YouTube caption carries at most 5 tags in total.
CHANNEL_LIMITS: Dict[str, int] = {"facebook": 3, "instagram": 5, "tiktok": 5, "youtube": 4, "threads": 1}
DEFAULT_LIMIT = 5
YOUTUBE_EXTRA_TAG = "#shorts"
CACHE_TTL_SECONDS = 24 * 3600
CACHE_FILENAME = "hashtag_cache.json"
PROVIDER_TIMEOUT_SECONDS = 3

# Spam / engagement-bait tags that must never be added by a provider.
BLOCKED_TAGS = {
    "#fyp", "#foryou", "#foryoupage", "#viral", "#viralvideo", "#trending",
    "#follow4follow", "#f4f", "#followforfollow", "#followme", "#followback",
    "#like4like", "#l4l", "#likeforlike", "#likeforlikes", "#instagood",
    "#picoftheday", "#photooftheday", "#explorepage", "#reelsinstagram",
    "#spam", "#giveaway", "#crypto", "#forex",
}

# Hashtag-safe: "#" followed by word characters only (letters incl.
# accents, digits, underscore). Python's \w is UNICODE for str patterns.
HASHTAG_RE = re.compile(r"^#\w+$", re.UNICODE)
HASHTAG_TOKEN_RE = re.compile(r"#\w+", re.UNICODE)

STOPWORDS = {
    # EN
    "the", "and", "for", "with", "your", "yours", "you", "our", "ours",
    "this", "that", "from", "into", "how", "why", "what", "when", "will",
    "are", "was", "were", "has", "have", "had", "its", "it", "in", "on",
    "of", "to", "a", "an", "is", "at", "by", "or", "as", "be",
    # FR
    "les", "des", "une", "pour", "avec", "votre", "vos", "notre", "nos",
    "dans", "sur", "chez", "est", "sont", "plus", "mais", "qui", "que",
    "aux", "du", "de", "la", "le", "et", "en", "un", "au", "ce", "cette",
    "ces", "il", "elle", "nous", "vous", "ils", "elles", "pas", "par",
    "comme", "se", "sa", "ses", "son", "leur", "leurs",
}


def _now_ts(now) -> float:
    if now is None:
        return time.time()
    if isinstance(now, (int, float)):
        return float(now)
    try:  # datetime-like
        return float(now.timestamp())
    except Exception:  # noqa: BLE001
        return time.time()


def _slug(text: str) -> str:
    s = re.sub(r"[^\w]+", "-", str(text).lower(), flags=re.UNICODE).strip("-_")
    return s


def derive_topic_terms(title: str, extra: Optional[Iterable] = None) -> List[str]:
    """Topic terms from the reel title (words >= 4 chars, EN/FR stopwords
    removed) plus slug/keyword tokens the job supplies (e.g. job keywords
    from worker.normalize_reel). Order is preserved, duplicates dropped."""
    terms: List[str] = []
    seen = set()

    def add(raw: str) -> None:
        for tok in re.findall(r"\w+", str(raw).lower(), flags=re.UNICODE):
            if len(tok) >= 4 and tok not in STOPWORDS and tok not in seen:
                seen.add(tok)
                terms.append(tok)

    add(title or "")
    for item in extra or []:
        if isinstance(item, (list, tuple)):
            for sub in item:
                add(str(sub))
        else:
            add(str(item))
    return terms[:8]


def extract_core_tags(caption: str) -> List[str]:
    """The portal's own tags for a caption: the tokens of its hashtag line,
    or - if there is no pure hashtag line - every #-token in order."""
    for line in (caption or "").split("\n"):
        toks = line.split()
        if toks and all(t.startswith("#") for t in toks):
            return list(toks)
    return HASHTAG_TOKEN_RE.findall(caption or "")


def _is_hashtag_line(line: str) -> bool:
    toks = line.split()
    return bool(toks) and all(t.startswith("#") for t in toks)


def _matches_topic(tag: str, terms: Sequence[str]) -> bool:
    body = tag.lstrip("#").lower()
    if not body:
        return False
    for term in terms:
        t = str(term).lower().lstrip("#")
        if t and (t in body or body in t):
            return True
    return False


def filter_candidates(candidates: Iterable, topic_terms: Sequence[str], exclude: Iterable[str] = ()) -> List[str]:
    """Provider tags that are allowed: not blocked, hashtag-safe and
    topically matching (tag contains a topic term or vice versa)."""
    out: List[str] = []
    seen = {t.lower() for t in exclude}
    for raw in candidates or []:
        tag = str(raw).strip()
        low = tag.lower()
        if low in BLOCKED_TAGS or low in seen:
            continue
        if not HASHTAG_RE.match(tag):
            continue
        if not _matches_topic(tag, topic_terms):
            continue
        seen.add(low)
        out.append(tag)
    return out


class HashtagCache:
    """JSON cache in the worker work dir. Key "<lang>|<topic-slug>", TTL
    24 h. A missing or corrupt file is simply an empty cache - reading or
    writing it never raises."""

    def __init__(self, path):
        self.path = Path(path)

    @classmethod
    def in_work_dir(cls, work_dir) -> "HashtagCache":
        return cls(Path(work_dir) / CACHE_FILENAME)

    @staticmethod
    def key(lang: str, topic_terms: Sequence[str]) -> str:
        slug = "-".join(_slug(t) for t in topic_terms if _slug(t))
        return f"{(lang or 'en').lower()}|{slug or 'default'}"

    def _load(self) -> Dict:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:  # noqa: BLE001 - corrupt/missing cache is ignored
            return {}

    def get(self, key: str, now=None) -> Optional[Dict]:
        try:
            entry = self._load().get(key)
            if not isinstance(entry, dict):
                return None
            if _now_ts(now) - float(entry.get("ts", 0)) > CACHE_TTL_SECONDS:
                return None
            if not isinstance(entry.get("tags"), list):
                return None
            return entry
        except Exception:  # noqa: BLE001
            return None

    def put(self, key: str, tags: Sequence[str], source: str, now=None) -> None:
        try:
            data = self._load()
            data[key] = {"ts": _now_ts(now), "tags": list(tags), "source": source}
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        except Exception:  # noqa: BLE001 - cache writes never break posting
            pass


def _cache_get(cache, key: str, now):
    if cache is None:
        return None
    try:
        if isinstance(cache, HashtagCache):
            return cache.get(key, now)
        if isinstance(cache, (str, Path)):
            return HashtagCache(cache).get(key, now)
        if isinstance(cache, dict):  # plain dict cache (tests / embedding)
            entry = cache.get(key)
            if isinstance(entry, dict) and _now_ts(now) - float(entry.get("ts", 0)) <= CACHE_TTL_SECONDS:
                return entry
    except Exception:  # noqa: BLE001
        return None
    return None


def _cache_put(cache, key: str, tags: Sequence[str], source: str, now) -> None:
    try:
        if isinstance(cache, HashtagCache):
            cache.put(key, tags, source, now)
        elif isinstance(cache, (str, Path)):
            HashtagCache(cache).put(key, tags, source, now)
        elif isinstance(cache, dict):
            cache[key] = {"ts": _now_ts(now), "tags": list(tags), "source": source}
    except Exception:  # noqa: BLE001
        pass


def _provider_name(fn, given: str = "") -> str:
    name = (given or getattr(fn, "__name__", "") or "provider").lower()
    if "youtube" in name:
        return "youtube"
    if name.startswith("ig") or "instagram" in name or "hashtag_search" in name:
        return "ig"
    return name


def _call_provider(fn, topic_terms: Sequence[str], lang: str) -> List[str]:
    try:
        return list(fn(list(topic_terms), lang) or [])
    except TypeError:
        return list(fn(list(topic_terms)) or [])


def enrich_caption(caption, platform, topic_terms, core_tags, providers, cache, now, lang: str = "en"):
    """-> (new_caption, {"tags": [...], "source": "youtube|ig|cache|static",
    "reason": "ok|cache_hit|no_provider|provider_error|no_candidates|
    all_filtered|lookup_error", ...}).

    Only the hashtag line of `caption` is replaced. `core_tags` (the tags
    of the original caption) always come first, in their original order;
    provider tags fill up to the channel limit. On ANY failure the
    original caption is returned unchanged with source="static" and a
    reason that says why.
    """
    original = caption or ""
    core_in = [str(t).strip() for t in (core_tags or []) if str(t).strip()]
    try:
        return _enrich(original, platform, list(topic_terms or []), core_in,
                       providers, cache, now, lang)
    except Exception:  # noqa: BLE001 - hard rule: lookup never breaks posting
        return original, {"tags": core_in, "source": "static", "reason": "lookup_error"}


def _enrich(caption, platform, topic_terms, core_tags, providers, cache, now, lang):
    plat = str(platform or "").lower()
    limit = CHANNEL_LIMITS.get(plat, DEFAULT_LIMIT)
    is_yt = plat == "youtube"
    # #shorts is re-appended at the end for YouTube, never counted twice.
    core = [t for t in core_tags if not (is_yt and t.lower() == YOUTUBE_EXTRA_TAG)]

    key = HashtagCache.key(lang, topic_terms)
    candidates: List[str] = []
    source = "static"
    reason = ""
    provider_errors: List[str] = []
    entry = _cache_get(cache, key, now)
    if entry is not None:
        candidates = filter_candidates(entry.get("tags") or [], topic_terms, exclude=core)
        if candidates:
            source, reason = "cache", "cache_hit"
    if not candidates:
        usable_providers = []
        for item in providers or []:
            if isinstance(item, (tuple, list)) and len(item) == 2:
                given, fn = str(item[0]), item[1]
            elif isinstance(item, dict) and "fn" in item:
                given, fn = str(item.get("name", "")), item["fn"]
            else:
                given, fn = "", item
            if callable(fn):
                usable_providers.append((given, fn))
        if not usable_providers:
            reason = "no_provider"
        saw_raw = False
        for given, fn in usable_providers:
            try:
                raw = _call_provider(fn, topic_terms, lang)
            except Exception as e:  # noqa: BLE001 - try the next provider, else static
                # Type name ONLY: the message can contain the request URL
                # including the API key - it must never reach a log/result.
                provider_errors.append(f"{_provider_name(fn, given)}:{type(e).__name__}")
                continue
            if raw:
                saw_raw = True
            usable = filter_candidates(raw, topic_terms, exclude=core)
            if usable:
                candidates, source, reason = usable, _provider_name(fn, given), "ok"
                _cache_put(cache, key, usable, source, now)
                break
        if not candidates and not reason:
            if saw_raw:
                reason = "all_filtered"
            elif provider_errors:
                reason = "provider_error"
            else:
                reason = "no_candidates"
    if not candidates:
        info: Dict = {"tags": list(core_tags), "source": "static", "reason": reason or "no_candidates"}
        if provider_errors:
            info["provider_errors"] = provider_errors
        return caption, info

    final: List[str] = []
    seen = set()
    for tag in core + candidates:
        if tag.lower() not in seen:
            seen.add(tag.lower())
            final.append(tag)
        if len(final) >= limit:
            break
    final = final[:limit]
    if is_yt:
        final.append(YOUTUBE_EXTRA_TAG)

    lines = caption.split("\n")
    for i, line in enumerate(lines):
        if _is_hashtag_line(line):
            lines[i] = " ".join(final)
            return "\n".join(lines), {"tags": final, "source": source, "reason": reason}
    new_caption = caption + ("\n" if caption.endswith("\n") or not caption else "\n\n") + " ".join(final) if caption else " ".join(final)
    return new_caption, {"tags": final, "source": source, "reason": reason}


def _get_json(url: str, timeout: float = PROVIDER_TIMEOUT_SECONDS, opener=None):
    req = urllib.request.Request(url, headers={"User-Agent": "tenant-reels-hashtag-lookup/1"})
    open_fn = opener or urllib.request.urlopen
    with open_fn(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _to_hashtag(text: str) -> str:
    body = re.sub(r"[^\w]+", "", str(text).replace(" ", ""), flags=re.UNICODE)
    return f"#{body}" if body else ""


def youtube_search(topic_terms: Sequence[str], lang: str = "en", *, api_key: str = "",
                   opener=None, timeout: float = PROVIDER_TIMEOUT_SECONDS) -> List[str]:
    """YouTube Data API provider (factory: make_youtube_provider).

    search (maxResults=5) for the topic, then read snippet.tags of the
    hits and turn them into hashtag candidates ("roof repair" ->
    "#roofrepair"). Quota is spared only via the 24 h cache in
    enrich_caption - this provider itself caches nothing.
    """
    if not api_key or not topic_terms:
        return []
    q = urllib.parse.urlencode({"part": "snippet", "type": "video", "maxResults": 5,
                                "q": " ".join(topic_terms), "key": api_key})
    data = _get_json(f"https://www.googleapis.com/youtube/v3/search?{q}", timeout=timeout, opener=opener)
    ids = [it["id"]["videoId"] for it in data.get("items", [])
           if isinstance(it, dict) and isinstance(it.get("id"), dict) and it["id"].get("videoId")]
    if not ids:
        return []
    q2 = urllib.parse.urlencode({"part": "snippet", "id": ",".join(ids), "key": api_key})
    videos = _get_json(f"https://www.googleapis.com/youtube/v3/videos?{q2}", timeout=timeout, opener=opener)
    out: List[str] = []
    for it in videos.get("items", []):
        for tag in (it.get("snippet") or {}).get("tags") or []:
            h = _to_hashtag(tag)
            if h and h not in out:
                out.append(h)
    return out


def make_youtube_provider(api_key: str, opener=None) -> Callable:
    def provider(topic_terms, lang="en"):
        return youtube_search(topic_terms, lang, api_key=api_key, opener=opener)
    provider.__name__ = "youtube_search"
    return provider


def ig_hashtag_search(topic_terms: Sequence[str], lang: str = "en", *, fb_token: str = "",
                      ig_user_id: str = "", opener=None,
                      timeout: float = PROVIDER_TIMEOUT_SECONDS) -> List[str]:
    """Instagram hashtag provider (factory: make_ig_provider).

    NOTE: ig_hashtag_search needs Meta's "Instagram Public Content
    Access" feature (App Review + Business Verification). Without that
    approval the Graph API rejects these calls, which is why this
    provider is OFF by default (HASHTAG_IG_SEARCH=1 required) and every
    failure falls back to the static caption.

    Flow: ig_hashtag_search for the first topic term -> top_media ->
    count hashtags in the media captions, most frequent first.
    """
    if not (fb_token and ig_user_id and topic_terms):
        return []
    q = urllib.parse.urlencode({"user_id": ig_user_id, "q": topic_terms[0], "access_token": fb_token})
    data = _get_json(f"https://graph.facebook.com/ig_hashtag_search?{q}", timeout=timeout, opener=opener)
    rows = data.get("data") or []
    if not rows or not rows[0].get("id"):
        return []
    q2 = urllib.parse.urlencode({"user_id": ig_user_id, "fields": "caption", "access_token": fb_token})
    media = _get_json(f"https://graph.facebook.com/{rows[0]['id']}/top_media?{q2}", timeout=timeout, opener=opener)
    counts: Counter = Counter()
    for it in media.get("data") or []:
        for tag in HASHTAG_TOKEN_RE.findall((it or {}).get("caption") or ""):
            counts[tag] += 1
    return [tag for tag, _n in counts.most_common()]


def make_ig_provider(fb_token: str, ig_user_id: str, opener=None) -> Callable:
    def provider(topic_terms, lang="en"):
        return ig_hashtag_search(topic_terms, lang, fb_token=fb_token, ig_user_id=ig_user_id, opener=opener)
    provider.__name__ = "ig_hashtag_search"
    return provider


def build_providers(cfg, lang: str = "en") -> List[Tuple[str, Callable]]:
    """Active providers for a Config, in order. YouTube only when a
    YOUTUBE_API_KEY is configured; Instagram only when HASHTAG_IG_SEARCH
    is on AND an FB token + IG user id exist (see ig_hashtag_search -
    needs Instagram Public Content Access, off by default)."""
    providers: List[Tuple[str, Callable]] = []
    if getattr(cfg, "youtube_api_key", ""):
        providers.append(("youtube", make_youtube_provider(cfg.youtube_api_key)))
    if getattr(cfg, "hashtag_ig_search", False) and getattr(cfg, "fb_token", "") and getattr(cfg, "ig_user_id", ""):
        providers.append(("ig", make_ig_provider(cfg.fb_token, cfg.ig_user_id)))
    return providers
