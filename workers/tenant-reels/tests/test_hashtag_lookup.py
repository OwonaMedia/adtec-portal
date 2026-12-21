import time
from datetime import datetime, timezone

from tenant_reels.config import Config
from tenant_reels.hashtag_lookup import (
    HashtagCache,
    build_providers,
    derive_topic_terms,
    enrich_caption,
    extract_core_tags,
)

NOW = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
LATER_1H = datetime(2026, 12, 12, 13, 0, tzinfo=timezone.utc)
LATER_25H = datetime(2026, 12, 13, 13, 0, tzinfo=timezone.utc)

IG_CAPTION = (
    "Strong roofing for Buea homes\n"
    "Link in bio\n"
    "#roofing #construction\n"
    "AI-generated content (images, voice and music)"
)
YT_CAPTION = "Roofing tips for Buea homes\n#roofing #construction"


def hashtag_line(caption):
    for line in caption.split("\n"):
        toks = line.split()
        if toks and all(t.startswith("#") for t in toks):
            return line
    return ""


def test_provider_tags_filtered_core_first_up_to_limit():
    # (a) passende + unpassende + gesperrte Tags: nur passende bis zum
    # Kanal-Limit (instagram = 5), Kern-Tags zuerst, Sperrliste raus.
    def provider(topic_terms, lang):
        return ["#roofingrepair", "#fyp", "#viral", "#gardening",
                "#roofingcameroon", "#follow4follow", "#constructionroofing",
                "#roofingtips", "#roofingextra"]

    new, info = enrich_caption(IG_CAPTION, "instagram", ["roofing"],
                               extract_core_tags(IG_CAPTION),
                               [("youtube", provider)], None, NOW)
    assert info["source"] == "youtube"
    assert info["tags"] == ["#roofing", "#construction", "#roofingrepair",
                            "#roofingcameroon", "#constructionroofing"]
    assert len(info["tags"]) == 5
    assert "#fyp" not in info["tags"] and "#viral" not in info["tags"]
    assert "#gardening" not in info["tags"]  # kein Themen-Match
    assert hashtag_line(new) == " ".join(info["tags"])


def test_provider_exception_falls_back_to_static():
    # (b) Provider wirft: Caption byte-identisch, source=static.
    def boom(topic_terms, lang):
        raise TimeoutError("provider down")

    new, info = enrich_caption(IG_CAPTION, "instagram", ["roofing"],
                               extract_core_tags(IG_CAPTION),
                               [("youtube", boom)], None, NOW)
    assert new == IG_CAPTION
    assert info["source"] == "static"


def test_cache_hit_within_24h_and_miss_after(tmp_path):
    # (c) Zweiter Aufruf < 24 h: Provider wird nicht erneut aufgerufen
    # (Zaehler bleibt 1, source=cache). Nach 24 h laeuft er wieder.
    calls = {"n": 0}

    def counting(topic_terms, lang):
        calls["n"] += 1
        return ["#roofingrepair"]

    cache = HashtagCache(tmp_path / "hashtag_cache.json")
    providers = [("youtube", counting)]
    core = extract_core_tags(IG_CAPTION)

    _new1, info1 = enrich_caption(IG_CAPTION, "instagram", ["roofing"], core, providers, cache, NOW)
    assert info1["source"] == "youtube" and calls["n"] == 1

    new2, info2 = enrich_caption(IG_CAPTION, "instagram", ["roofing"], core, providers, cache, LATER_1H)
    assert calls["n"] == 1 and info2["source"] == "cache"
    assert "#roofingrepair" in info2["tags"] and hashtag_line(new2)

    _new3, info3 = enrich_caption(IG_CAPTION, "instagram", ["roofing"], core, providers, cache, LATER_25H)
    assert calls["n"] == 2 and info3["source"] == "youtube"


def test_corrupt_cache_is_ignored(tmp_path):
    path = tmp_path / "hashtag_cache.json"
    path.write_text("{not json", encoding="utf-8")
    cache = HashtagCache(path)

    def provider(topic_terms, lang):
        return ["#roofingrepair"]

    _new, info = enrich_caption(IG_CAPTION, "instagram", ["roofing"],
                                extract_core_tags(IG_CAPTION),
                                [("youtube", provider)], cache, NOW)
    assert info["source"] == "youtube" and "#roofingrepair" in info["tags"]


def test_youtube_ends_with_shorts_and_ig_lines_untouched():
    # (d) YouTube: Hashtag-Zeile endet mit #shorts, gesamt <= 5 Tags.
    def provider(topic_terms, lang):
        return ["#roofingrepair", "#roofingtips", "#roofingcameroon", "#roofingextra"]

    yt_new, yt_info = enrich_caption(YT_CAPTION, "youtube", ["roofing"],
                                     extract_core_tags(YT_CAPTION),
                                     [("youtube", provider)], None, NOW)
    yt_tags = hashtag_line(yt_new).split()
    assert yt_tags[-1] == "#shorts" and yt_new.endswith("#shorts")
    assert len(yt_tags) <= 5 and yt_tags[:2] == ["#roofing", "#construction"]

    # IG: "Link in bio"-Zeile und KI-Hinweis bleiben byte-identisch,
    # nur die Hashtag-Zeile darf sich aendern.
    ig_new, _ig_info = enrich_caption(IG_CAPTION, "instagram", ["roofing"],
                                      extract_core_tags(IG_CAPTION),
                                      [("youtube", provider)], None, NOW)
    old_lines, new_lines = IG_CAPTION.split("\n"), ig_new.split("\n")
    assert len(old_lines) == len(new_lines)
    for old, new in zip(old_lines, new_lines):
        if not (old.split() and all(t.startswith("#") for t in old.split())):
            assert old == new
    assert "Link in bio" in new_lines
    assert "AI-generated content (images, voice and music)" in new_lines


def test_facebook_limit_is_three():
    def provider(topic_terms, lang):
        return ["#roofingrepair", "#roofingtips"]

    _new, info = enrich_caption(IG_CAPTION, "facebook", ["roofing"],
                                extract_core_tags(IG_CAPTION),
                                [("youtube", provider)], None, NOW)
    assert info["tags"] == ["#roofing", "#construction", "#roofingrepair"]


def test_topic_terms_from_title_and_slug_tokens():
    terms = derive_topic_terms("The best roofing guide for your home", extra=["roof-repair-buea"])
    assert "roofing" in terms and "guide" in terms
    assert "the" not in terms and "your" not in terms  # Stoppwoerter
    assert "roof" in terms and "buea" in terms  # Slug-Tokens


def test_providers_off_by_default_and_gated_by_env():
    base = {"TENANT_ID": "adtec", "PORTAL_BASE_URL": "https://adtec.example", "CRON_SECRET": "x"}
    assert build_providers(Config.from_env(base)) == []
    yt = Config.from_env({**base, "YOUTUBE_API_KEY": "SECRETKEY123"})
    assert [name for name, _fn in build_providers(yt)] == ["youtube"]
    # IG nur mit HASHTAG_IG_SEARCH=1 UND FB-Token + IG-User-ID.
    ig_off = Config.from_env({**base, "FACEBOOK_PAGE_ACCESS_TOKEN": "t",
                              "INSTAGRAM_BUSINESS_ACCOUNT_ID": "42"})
    assert build_providers(ig_off) == []
    ig_on = Config.from_env({**base, "HASHTAG_IG_SEARCH": "1", "FACEBOOK_PAGE_ACCESS_TOKEN": "t",
                             "INSTAGRAM_BUSINESS_ACCOUNT_ID": "42"})
    assert [name for name, _fn in build_providers(ig_on)] == ["ig"]
    assert "SECRETKEY123" not in repr(yt)  # API-Key ist ein Secret, nie im repr
    assert time.time() > 0  # (Import-Anker, kein Zeit-Test)


def test_reason_ok_on_live_hit():
    def provider(topic_terms, lang):
        return ["#roofingrepair"]

    _new, info = enrich_caption(IG_CAPTION, "instagram", ["roofing"],
                                extract_core_tags(IG_CAPTION),
                                [("youtube", provider)], None, NOW)
    assert info["source"] == "youtube" and info["reason"] == "ok"


def test_reason_no_provider_when_none_configured():
    new, info = enrich_caption(IG_CAPTION, "instagram", ["roofing"],
                               extract_core_tags(IG_CAPTION), [], None, NOW)
    assert new == IG_CAPTION
    assert info["source"] == "static" and info["reason"] == "no_provider"


def test_reason_provider_error_records_type_only_never_message():
    # Die Fehlermeldung eines Providers kann die Request-URL samt API-Key
    # enthalten - ins Ergebnis darf nur der Ausnahme-TYP, nie der Text.
    def boom(topic_terms, lang):
        raise RuntimeError("GET https://example.test/?key=SECRETKEY123 failed")

    new, info = enrich_caption(IG_CAPTION, "instagram", ["roofing"],
                               extract_core_tags(IG_CAPTION),
                               [("youtube", boom)], None, NOW)
    assert new == IG_CAPTION
    assert info["source"] == "static" and info["reason"] == "provider_error"
    assert info["provider_errors"] == ["youtube:RuntimeError"]
    assert "SECRETKEY123" not in repr(info)


def test_reason_no_candidates_when_provider_returns_empty():
    def empty(topic_terms, lang):
        return []

    _new, info = enrich_caption(IG_CAPTION, "instagram", ["roofing"],
                                extract_core_tags(IG_CAPTION),
                                [("youtube", empty)], None, NOW)
    assert info["source"] == "static" and info["reason"] == "no_candidates"


def test_reason_all_filtered_when_candidates_miss_the_topic():
    def offtopic(topic_terms, lang):
        return ["#gardening", "#cookingtips"]

    _new, info = enrich_caption(IG_CAPTION, "instagram", ["roofing"],
                                extract_core_tags(IG_CAPTION),
                                [("youtube", offtopic)], None, NOW)
    assert info["source"] == "static" and info["reason"] == "all_filtered"


def test_reason_cache_hit(tmp_path):
    def counting(topic_terms, lang):
        return ["#roofingrepair"]

    cache = HashtagCache(tmp_path / "hashtag_cache.json")
    providers = [("youtube", counting)]
    core = extract_core_tags(IG_CAPTION)
    enrich_caption(IG_CAPTION, "instagram", ["roofing"], core, providers, cache, NOW)
    _new, info = enrich_caption(IG_CAPTION, "instagram", ["roofing"], core, providers, cache, LATER_1H)
    assert info["source"] == "cache" and info["reason"] == "cache_hit"
