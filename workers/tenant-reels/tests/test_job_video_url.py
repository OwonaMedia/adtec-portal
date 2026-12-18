"""Job-specific public video URLs (incident 17.12.2026).

With branding on, apply_branding() returned a fixed "final.mp4" for every
job, and process_job copied it into the tenant's shared public dir under
that name - so ALL jobs of a tenant shared ONE public URL. A later render
overwrote the file, and a publish-only pass for an earlier job downloaded
whatever the URL then served: job f40c81a0 (FR roofing) posted the EN video
of job b6c98fb4 on Threads and YouTube, with the FR captions.

These tests pin the invariant: a job's public video URL always carries
that job's own id, two jobs never share a URL, and a publish-only pass
references the URL stored for its own job. They also pin that a
Threads-only success is forwarded to the portal as externalIds (before
this fix it reported "published" with externalIds={}).
"""
import shutil
import subprocess
from pathlib import Path

import pytest
from tenant_reels import branding, worker
from tenant_reels.config import Config

HAVE_FFMPEG = bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def cfg(**kw):
    env = {"TENANT_ID": "demo", "TR_ASSET_DIRS": "/srv/assets/demo:/srv/assets/_shared"}
    env.update(kw)
    return Config.from_env(env)


def _mk(path: Path, *args: str):
    subprocess.run(["ffmpeg", "-nostdin", "-y", *args, str(path)], check=True, capture_output=True, timeout=120)


@pytest.fixture()
def brand_dir(tmp_path):
    d = tmp_path / "branding"
    d.mkdir()
    _mk(d / "bug.png", "-f", "lavfi", "-i", "color=c=red:s=470x125", "-frames:v", "1")
    _mk(d / "sting.wav", "-f", "lavfi", "-i", "sine=frequency=880:duration=2", "-ar", "48000")
    _mk(d / "outro-portrait.mp4", "-f", "lavfi", "-i", "color=c=0x003366:s=1080x1920:r=30:duration=2",
        "-f", "lavfi", "-i", "sine=frequency=220:duration=2", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac")
    return d


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg required")
def test_branding_output_keeps_the_reels_job_name(tmp_path, brand_dir):
    # The branded file must carry the job's name, not a fixed "final.mp4":
    # two jobs of the same tenant/language must not collapse onto one file.
    c = cfg(TR_BRANDING_ENABLED="1", TR_BRANDING_DIR=str(brand_dir))
    names = []
    for jid in ("job-url-aaaa", "job-url-bbbb"):
        reel = tmp_path / f"{jid}.mp4"
        _mk(reel, "-f", "lavfi", "-i", "color=c=0x777777:s=1080x1920:r=30:duration=6",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac")
        info = branding.apply_branding(reel, c, tmp_path / f"out-{jid}")
        names.append(info["file"].name)
    assert names == ["job-url-aaaa.mp4", "job-url-bbbb.mp4"]


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg required")
def test_two_branded_jobs_get_distinct_public_urls(tmp_path, brand_dir):
    # End to end through process_job (test mode + explicit public copy, so
    # nothing is posted): same tenant, same language, branding on - the two
    # jobs must land under two different, job-named public URLs, and no
    # shared final.mp4 may appear in the public dir.
    from tenant_reels.worker import process_job
    assets = tmp_path / "assets"
    assets.mkdir()
    for i, col in enumerate(("0x335577", "0x775533", "0x557733", "0x553377")):
        _mk(assets / f"a{i}.jpg", "-f", "lavfi", "-i", f"color=c={col}:s=1200x1800", "-frames:v", "1")
    public = tmp_path / "public"
    c = Config.from_env({"TENANT_ID": "demo", "TR_WORK_DIR": str(tmp_path / "work"),
                         "TR_ASSET_DIRS": str(assets), "TR_PUBLIC_DIR": str(public),
                         "TR_GENERIC_VOICE_ENGINE": "none",
                         "TR_BRANDING_ENABLED": "1", "TR_BRANDING_DIR": str(brand_dir)})
    urls = {}
    for jid in ("job-url-aaaa", "job-url-bbbb"):
        job = {"id": jid, "lang": "en", "author": "A N Other",
               "title": "URL smoke", "hook": "URL smoke hook",
               "script": "A short script for the URL smoke render.", "keywords": ["construction"]}
        res = process_job(job, c, public_copy=True)
        assert res["status"] == "test_rendered", res
        assert res["branding"]["applied"]
        urls[jid] = res["video_url"]
    assert urls["job-url-aaaa"].endswith("/job-url-aaaa.mp4"), urls
    assert urls["job-url-bbbb"].endswith("/job-url-bbbb.mp4"), urls
    assert urls["job-url-aaaa"] != urls["job-url-bbbb"]
    assert (public / "job-url-aaaa.mp4").is_file()
    assert (public / "job-url-bbbb.mp4").is_file()
    assert not (public / "final.mp4").exists()


def test_publish_only_uses_the_jobs_own_url_and_reports_threads_id(tmp_path, monkeypatch):
    # A publish-only pass must download and post the file stored for THIS
    # job (its own video_url), never a tenant-wide address; and a
    # Threads-only success must reach the portal as externalIds instead of
    # vanishing into "published" with externalIds={} (17.12.2026).
    c = cfg(REELS_TEST_MODE="0", TR_WORK_DIR=str(tmp_path))
    seen = {}

    def fake_download(url, dest, timeout=0):
        seen["download_url"] = url
        Path(dest).write_bytes(b"video-bytes")
        return 11

    def fake_publish(cfg_, video, caption, video_url, title, captions=None, topic_terms=None, lang="en",
                     skip_platforms=frozenset()):
        seen["publish_url"] = video_url
        return {"platform_ids": {"threads_id": "th-123"}, "hashtag_lookup": {}, "skipped": []}

    monkeypatch.setattr(worker.pub, "publish", fake_publish)
    job = {"id": "job-fr-f40c", "lang": "fr", "title": "Toiture a Buea",
           "video_url": "https://cdn.test/job-fr-f40c.mp4",
           "cover_url": "https://cdn.test/job-fr-f40c.cover.jpg",
           "captions": {"facebook": "fr cap"}, "external_ids": {}}
    res = worker.publish_only_job(job, c, downloader=fake_download)
    assert seen["download_url"] == "https://cdn.test/job-fr-f40c.mp4"
    assert seen["publish_url"] == "https://cdn.test/job-fr-f40c.mp4"
    assert res["status"] == "posted"
    payload = worker.portal_payload(res, True)
    assert payload["status"] == "published"
    assert payload["externalIds"] == {"threads": "th-123"}
