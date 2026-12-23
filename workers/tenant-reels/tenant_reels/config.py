"""Configuration from the environment (one env file per tenant). Secrets only ever come from the environment."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Mapping, Optional

TRUE = {"1", "true", "yes", "on"}
MIN_SECONDS, MAX_SECONDS = 30, 45
AI_HARD_CAP = 1  # at most one generated (FLUX) scene per reel, whatever the env says


def truthy(v: Optional[str], default: bool = False) -> bool:
    if v is None or str(v).strip() == "":
        return default
    return str(v).strip().lower() in TRUE


def load_env_file(path: Path) -> Dict[str, str]:
    """Parse KEY=VALUE lines (no shell, no export). Values are never logged."""
    out: Dict[str, str] = {}
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


@dataclass
class Config:
    tenant_id: str
    portal_base_url: str = ""
    cron_secret: str = field(default="", repr=False)
    test_mode: bool = True
    report_in_test_mode: bool = False
    brand_name: str = ""
    site_url: str = ""
    work_dir: Path = Path("/opt/tenant-reels/work")
    public_dir: Path = Path("/opt/tenant-reels/public")
    public_base_url: str = ""
    tz: str = "Europe/Berlin"
    reel_seconds: int = 40
    scenes: int = 5   # Untergrenze; die echte Szenenzahl setzt der Cutter-Deckel (render.MAX_SCENE_SECONDS)
    ai_images: bool = False
    ai_max: int = 1
    cf_account_id: str = ""
    cf_api_token: str = field(default="", repr=False)
    pexels_key: str = field(default="", repr=False)
    pixabay_key: str = field(default="", repr=False)  # zweiter Stock-Video-Pool; leer = fail-open nur Pexels
    asset_dirs: List[str] = field(default_factory=list)
    music_url: str = "http://127.0.0.1:8001"
    music_token: str = field(default="", repr=False)
    music_genre: str = "afrobeats"
    music_lock_genre: bool = False
    music_timeout: int = 180
    music_recent_n: int = 10
    music_history_path: str = ""
    music_ignore_busy: bool = False
    duck_db: float = 12.0
    voice_over_bed_lu: float = 1.0
    voice_lead_s: float = 0.4
    voice_fit: bool = True
    voice_share: float = 0.5
    voice_pause_max: float = 0.3  # interne Pausen laenger als das werden auf 0.3 s gekuerzt
    allow_synth_music: Optional[bool] = None
    generic_engine: str = "auto"  # auto | kokoro | piper | none
    kokoro_script: str = "/opt/ndasi-content/python/ndasi_content/kokoro_voice.py"  # NDASI Kokoro-Wrapper (generisch, kein Klon)
    kokoro_python: str = "/opt/kokoro-venv/bin/python"
    kokoro_model: str = "/opt/kokoro/kokoro-v1.0.onnx"
    kokoro_voices: str = "/opt/kokoro/voices-v1.0.bin"
    kokoro_voice_fr: str = "ff_siwis"
    kokoro_voice_en: str = "am_michael"  # NDASI-Stand (männlich, Apache 2.0, Lizenz geprüft NDASI PR #29, 10.12.2026)
    piper_model_en: str = ""
    piper_model_fr: str = ""
    piper_bin: str = "piper"
    piper_speaker_fr: int = 0
    piper_speaker_en: int = 0
    branding_enabled: bool = False   # intro/outro branding (bug + sting + outro), default OFF per tenant
    branding_dir: str = ""           # default: <first asset dir>/branding (server-side assets, not in the repo)
    repair_consult_mode: str = "off"  # C3-Bridge (Repair): off | shadow | enforce - Regie-Befunde gehen an Repair
    branding_bug_seconds: float = 3.0
    branding_duck_db: float = 10.0   # reel track ducks this far below the sting at the start
    social_dir: str = "/opt/social-campaign"
    fb_page_id: str = ""
    fb_token: str = field(default="", repr=False)
    ig_user_id: str = ""
    threads_user_id: str = ""
    threads_token: str = field(default="", repr=False)
    yt_token_file: str = ""
    yt_client_id: str = ""
    yt_client_secret: str = field(default="", repr=False)  # OAuth client secret; post_youtube.py needs it for the token refresh
    youtube_api_key: str = field(default="", repr=False)  # only enables the hashtag lookup provider
    hashtag_ig_search: bool = False  # IG hashtag lookup, default OFF (needs Meta Instagram Public Content Access)
    cooldown_hours: float = 11.0
    http_timeout: int = 30

    @property
    def branding_path(self) -> Path:
        if self.branding_dir:
            return Path(self.branding_dir)
        base = self.asset_dirs[0] if self.asset_dirs else f"/opt/tenant-reels/assets/{self.tenant_id}"
        return Path(base) / "branding"

    @property
    def synth_music_ok(self) -> bool:
        return self.test_mode if self.allow_synth_music is None else self.allow_synth_music

    @classmethod
    def from_env(cls, env: Optional[Mapping[str, str]] = None) -> "Config":
        e = dict(os.environ if env is None else env)
        g = lambda k, d="": (e.get(k) if e.get(k) not in (None, "") else d)  # noqa: E731
        tenant = g("TENANT_ID").strip().lower()
        if not tenant:
            raise ValueError("TENANT_ID is required")
        secs = int(g("TR_REEL_SECONDS", "40"))
        c = cls(
            tenant_id=tenant,
            portal_base_url=g("PORTAL_BASE_URL").rstrip("/"),
            cron_secret=g("CRON_SECRET"),
            test_mode=truthy(e.get("REELS_TEST_MODE"), True),  # default ON; only an explicit 0 turns it off
            report_in_test_mode=truthy(e.get("TR_REPORT_IN_TEST_MODE"), False),
            brand_name=g("TR_BRAND_NAME", tenant.upper()),
            site_url=g("TR_SITE_URL"),
            work_dir=Path(g("TR_WORK_DIR", f"/opt/tenant-reels/work/{tenant}")),
            public_dir=Path(g("TR_PUBLIC_DIR", f"/opt/social-campaign/assets/covers/tenant-reels/{tenant}/reels")),
            public_base_url=g("TR_PUBLIC_BASE_URL", f"https://owonamedia.de/covers/tenant-reels/{tenant}/reels").rstrip("/"),
            tz=g("TR_TZ", "Europe/Berlin"),
            reel_seconds=max(MIN_SECONDS, min(MAX_SECONDS, secs)),
            scenes=max(3, min(8, int(g("TR_SCENES", "5")))),
            ai_images=truthy(e.get("TR_AI_IMAGES"), False),
            ai_max=max(0, min(AI_HARD_CAP, int(g("TR_AI_MAX", "1")))),
            cf_account_id=g("CLOUDFLARE_ACCOUNT_ID"),
            cf_api_token=g("CLOUDFLARE_API_TOKEN"),
            pexels_key=g("PEXELS_API_KEY"),
            pixabay_key=g("PIXABAY_API_KEY"),
            asset_dirs=[p for p in g("TR_ASSET_DIRS", f"/opt/tenant-reels/assets/{tenant}:/opt/tenant-reels/assets/_shared").split(":") if p],
            music_url=g("TR_MUSIC_URL", "http://127.0.0.1:8001").rstrip("/"),
            music_token=g("MCP_API_TOKEN"),
            music_genre=g("TR_MUSIC_GENRE", "afrobeats"),
            music_lock_genre=truthy(e.get("TR_MUSIC_LOCK_GENRE"), False),
            music_timeout=int(g("TR_MUSIC_TIMEOUT", "180") or 180),
            music_recent_n=int(g("TR_MUSIC_RECENT_N", "10") or 10),
            music_history_path=g("TR_MUSIC_HISTORY"),
            music_ignore_busy=truthy(e.get("TR_MUSIC_IGNORE_BUSY"), False),
            duck_db=float(g("TR_DUCK_DB", "12") or 12),
            voice_over_bed_lu=float(g("TR_VOICE_OVER_BED_LU", "1") or 1),
            voice_lead_s=float(g("TR_VOICE_LEAD_S", "0.4") or 0.4),
            voice_fit=truthy(e.get("TR_VOICE_FIT"), True),
            voice_share=float(g("TR_VOICE_SHARE", "0.5") or 0.5),
            voice_pause_max=float(g("TR_VOICE_PAUSE_MAX", "0.3") or 0),
            allow_synth_music=(truthy(e.get("TR_ALLOW_SYNTH_MUSIC")) if g("TR_ALLOW_SYNTH_MUSIC") else None),
            generic_engine=g("TR_GENERIC_VOICE_ENGINE", "auto").lower(),
            kokoro_script=g("TR_KOKORO_SCRIPT", "/opt/ndasi-content/python/ndasi_content/kokoro_voice.py"),
            kokoro_python=g("TR_KOKORO_PYTHON", "/opt/kokoro-venv/bin/python"),
            kokoro_model=g("TR_KOKORO_MODEL", "/opt/kokoro/kokoro-v1.0.onnx"),
            kokoro_voices=g("TR_KOKORO_VOICES", "/opt/kokoro/voices-v1.0.bin"),
            kokoro_voice_fr=g("TR_KOKORO_VOICE_FR", "ff_siwis"),
            kokoro_voice_en=g("TR_KOKORO_VOICE_EN"),
            piper_model_en=g("TR_PIPER_MODEL_EN"),
            piper_model_fr=g("TR_PIPER_MODEL_FR"),
            piper_bin=g("TR_PIPER_BIN", "piper"),
            piper_speaker_fr=int(g("TR_PIPER_SPEAKER_FR", "0") or 0),
            piper_speaker_en=int(g("TR_PIPER_SPEAKER_EN", "0") or 0),
            repair_consult_mode=(g("TR_REPAIR_CONSULT_MODE") or g("REPAIR_CONSULT_MODE", "off")).strip().lower(),
            branding_enabled=truthy(e.get("TR_BRANDING_ENABLED"), False),
            branding_dir=g("TR_BRANDING_DIR"),
            branding_bug_seconds=float(g("TR_BRANDING_BUG_SECONDS", "3") or 3),
            branding_duck_db=float(g("TR_BRANDING_DUCK_DB", "10") or 10),
            social_dir=g("TR_SOCIAL_DIR", "/opt/social-campaign"),
            fb_page_id=g("FACEBOOK_PAGE_ID"),
            fb_token=g("FACEBOOK_PAGE_ACCESS_TOKEN"),
            ig_user_id=g("INSTAGRAM_BUSINESS_ACCOUNT_ID"),
            threads_user_id=g("THREADS_USER_ID"),
            threads_token=g("THREADS_ACCESS_TOKEN"),
            yt_token_file=g("YT_TOKEN_FILE"),
            yt_client_id=g("YT_CLIENT_ID"),
            yt_client_secret=g("YT_CLIENT_SECRET"),
            youtube_api_key=g("YOUTUBE_API_KEY"),
            hashtag_ig_search=truthy(e.get("HASHTAG_IG_SEARCH"), False),
            cooldown_hours=float(g("TR_COOLDOWN_HOURS", "11")),
            http_timeout=int(g("TR_HTTP_TIMEOUT", "30")),
        )
        return c
