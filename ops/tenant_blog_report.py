#!/usr/bin/env python3
"""Tenant-Blog-Reporter (13.12.2026, Auftrag Firmin).

Sendet nach jedem tenant-blog@<tenant>-Lauf EINEN kurzen Bericht an den
zentralen ADMIN-Chat (Firmins persoenlicher Chat, Quelle: ADMIN_CHAT_ID in
/opt/social-campaign/doctor_bot.py, Token: DOCTOR_BOT_TOKEN in
/opt/social-campaign/.env). NIEMALS an Mandanten-/Kunden-Chats.

Erfolg + neue Beitraege werden belegt aus:
  1) Journal des Blog-Jobs (HTTP-Code + Antwort-Body {ok, generated, llm, images})
  2) Sitemap des Portals (lastmod = Laufdatum) + Beitrags-Titel je Sprache

Idempotenz: Zustandsdatei je Mandant (/var/lib/tenant-blog-report/<tenant>.json)
mit verarbeiteter Lauf-ID (Journal-Zeitstempel des Lauf-Starts) und bereits
berichteten Slugs. Reporter-Fehler enden immer mit Exit 0 (Blog-Lauf wird nie
blockiert; die systemd-Verknuepfung nutzt zusaetzlich das "-"-Praefix).
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo

BERLIN = ZoneInfo("Europe/Berlin")
STATE_DIR = "/var/lib/tenant-blog-report"
TENANT_ENV = "/etc/tenant-reels/{tenant}.env"
SOCIAL_ENV = "/opt/social-campaign/.env"
DOCTOR_BOT = "/opt/social-campaign/doctor_bot.py"
UA = {"User-Agent": "tenant-blog-report/1.0"}


def log(msg: str) -> None:
    print(f"[tenant-blog-report] {msg}", flush=True)


# Fehler -> Satz (Firmin-Regel 19.12.: Telegram-Meldungen nur in einfacher
# deutscher Sprache; rohe Codes/Werte gehoeren nur ins Server-Log).
def plain_reasons(run: dict, slugs: list[str]) -> list[str]:
    """Einfache Saetze statt roher Job-Werte; Rohwerte gehen nur ins Log."""
    body = run.get("body") or {}
    log(f"Rohwerte Lauf: http={run.get('http')} body={body}")
    sentences: list[str] = []
    if run.get("http") is None:
        sentences.append("Vom Blog-Lauf wurde kein Ergebnis gefunden.")
        return sentences
    if run.get("http") != 200:
        sentences.append("Der Blog-Lauf ist mit einem Fehler zu Ende gegangen.")
        return sentences
    generated = body.get("generated")
    if not generated or int(generated) < 1:
        sentences.append("Es wurde kein neuer Beitrag erstellt.")
    if body.get("llm") == "failed":
        sentences.append("Der Text konnte nicht erstellt werden.")
    elif body.get("llm") not in (None, "", "ready", "ok", "stored"):
        sentences.append("Beim Text gab es ein Problem.")
    if body.get("images") == "failed":
        sentences.append("Die Bilder konnten nicht erstellt werden.")
    elif body.get("images") not in (None, "", "stored", "ok", "ready"):
        sentences.append("Bei den Bildern gab es ein Problem.")
    if not slugs:
        sentences.append("Es ist kein neuer Beitrag erschienen.")
    if not sentences:
        sentences.append("Es gab ein Problem, das ich noch nicht einordnen kann.")
    return sentences


def parse_env_file(path: str) -> dict:
    out = {}
    try:
        with open(path, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
    except OSError as e:
        log(f"env {path} nicht lesbar: {e}")
    return out


def fetch(url: str, timeout: int = 30) -> tuple[int, str]:
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except Exception as e:  # noqa: BLE001
        log(f"fetch {url} fehlgeschlagen: {e}")
        return 0, ""


def admin_target() -> tuple[str, str]:
    """(token, chat_id) des zentralen Admin-Chats; Werte werden nie geloggt."""
    env = parse_env_file(SOCIAL_ENV)
    token = env.get("DOCTOR_BOT_TOKEN", "")
    chat = ""
    try:
        with open(DOCTOR_BOT, encoding="utf-8", errors="replace") as fh:
            m = re.search(r"^ADMIN_CHAT_ID\s*=\s*(\d+)", fh.read(), re.M)
            if m:
                chat = m.group(1)
    except OSError as e:
        log(f"doctor_bot.py nicht lesbar: {e}")
    return token, chat


def tg_send(token: str, chat_id: str, text: str) -> bool:
    data = json.dumps({"chat_id": chat_id, "text": text}).encode()
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendMessage",
        data=data, headers={"Content-Type": "application/json", **UA})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            body = json.loads(r.read().decode("utf-8", errors="replace"))
            return bool(body.get("ok"))
    except Exception as e:  # noqa: BLE001
        log(f"Telegram-Versand fehlgeschlagen: {e}")
        return False


def journal_runs(tenant: str, since: str, until: str | None) -> list[dict]:
    """Alle Laeufe des Blog-Jobs im Fenster: [{run_id, start, http, body}]"""
    cmd = ["journalctl", "-u", f"tenant-blog@{tenant}.service",
           "--since", since, "-o", "json", "--no-pager"]
    if until:
        cmd += ["--until", until]
    try:
        raw = subprocess.run(cmd, capture_output=True, text=True, timeout=60).stdout
    except Exception as e:  # noqa: BLE001
        log(f"journalctl fehlgeschlagen: {e}")
        return []
    runs, cur = [], None
    for line in raw.splitlines():
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            continue
        msg = rec.get("MESSAGE", "")
        ts = int(rec.get("__REALTIME_TIMESTAMP", "0")) / 1e6
        when = dt.datetime.fromtimestamp(ts, BERLIN)
        if msg.startswith("Starting tenant-blog@"):
            cur = {"run_id": f"{tenant}:{int(ts)}", "start": when, "http": None, "body": None}
            runs.append(cur)
        elif "blog job HTTP" in msg and cur is not None:
            m = re.search(r"blog job HTTP (\d+)(?: body: (\{.*\}))?", msg)
            if m:
                cur["http"] = int(m.group(1))
                if m.group(2):
                    try:
                        cur["body"] = json.loads(m.group(2))
                    except json.JSONDecodeError:
                        cur["body"] = None
    return runs


def sitemap_posts(base: str, date_s: str) -> dict[str, dict[str, str]]:
    """Slugs mit lastmod == date_s -> {lang: url}"""
    status, xml = fetch(f"{base}/sitemap.xml")
    if status != 200 or not xml:
        log(f"Sitemap nicht lesbar (HTTP {status})")
        return {}
    posts: dict[str, dict[str, str]] = {}
    try:
        root = ET.fromstring(xml)
    except ET.ParseError as e:
        log(f"Sitemap-XML defekt: {e}")
        return {}
    ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    for url_el in root.findall("sm:url", ns):
        loc = (url_el.findtext("sm:loc", default="", namespaces=ns) or "").strip()
        lastmod = (url_el.findtext("sm:lastmod", default="", namespaces=ns) or "").strip()
        if lastmod != date_s or "/blog/" not in loc:
            continue
        m = re.match(r"^(.*?/blog/[^?&#]+?)(?:\.html)?(?:\?lang=(en|fr))?$", loc)
        if not m:
            continue
        slug = m.group(1).rstrip("/").split("/blog/", 1)[1]
        lang = m.group(2) or "en"
        posts.setdefault(slug, {})[lang] = loc
    return posts


def page_title(url: str) -> str:
    status, html = fetch(url, timeout=20)
    if status != 200:
        return ""
    m = re.search(r"<title>([^<]+)</title>", html)
    if not m:
        return ""
    title = re.sub(r"\s+", " ", m.group(1)).strip()
    return re.sub(r"\s*[·|–-]\s*[A-Za-z0-9& ]+$", "", title).strip() or title


def build_report(tenant: str, brand: str, run: dict, base: str) -> tuple[str, list[str]]:
    date_s = run["start"].strftime("%Y-%m-%d")
    when = run["start"].strftime("%d.%m.%Y, Lauf %H:%M")
    label = brand or tenant.upper()
    posts = sitemap_posts(base, date_s)
    body = run.get("body") or {}
    generated = body.get("generated")
    slugs = sorted(posts.keys())
    if run.get("http") == 200 and generated and int(generated) >= 1 and slugs:
        lines = [f"✅ Blog-Bericht [{label}] – veröffentlicht ({when} Uhr)"]
        for slug in slugs:
            for lang in ("en", "fr"):
                url = posts[slug].get(lang)
                if not url:
                    cand = f"{base}/blog/{slug}?lang={lang}"
                    st, _ = fetch(cand, timeout=15)
                    if st == 200:
                        url = cand
                if url:
                    title = page_title(url) or slug
                    lines.append(f"{lang.upper()}: {title} – {url}")
        lines.append("Du musst nichts tun.")
        return "\n".join(lines), slugs
    # Fehlerfaelle: nur einfache Saetze in die Meldung, Rohwerte nur ins Log
    lines = [f"❌ Blog-Bericht [{label}] – NICHT veröffentlicht ({when} Uhr)"]
    lines.extend(plain_reasons(run, slugs))
    if slugs:  # Beitrag da, aber Job meldete 0 -> trotzdem Links zeigen
        for slug in slugs:
            for lang, url in sorted(posts[slug].items()):
                lines.append(f"{lang.upper()}: {page_title(url) or slug} – {url}")
    lines.append("Du musst nichts tun.")
    return "\n".join(lines), slugs


def load_state(tenant: str) -> dict:
    path = os.path.join(STATE_DIR, f"{tenant}.json")
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:  # noqa: BLE001
        return {"reported_runs": [], "reported_slugs": []}


def save_state(tenant: str, state: dict) -> None:
    os.makedirs(STATE_DIR, exist_ok=True)
    path = os.path.join(STATE_DIR, f"{tenant}.json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(state, fh, indent=1)
    os.replace(tmp, path)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("tenant", choices=["adtec", "nhy"])
    ap.add_argument("--dry-run", action="store_true", help="nicht senden, kein Zustand")
    ap.add_argument("--date", help="Laufdatum YYYY-MM-DD (statt letzter Lauf)")
    args = ap.parse_args()
    tenant = args.tenant
    try:
        delay = int(os.environ.get("REPORT_DELAY_SEC", "20"))
        if not args.dry_run and delay > 0:
            time.sleep(delay)
        env = parse_env_file(TENANT_ENV.format(tenant=tenant))
        base = (env.get("PORTAL_BASE_URL") or "").rstrip("/")
        brand = env.get("TR_BRAND_NAME", "")
        if not base:
            log(f"{tenant}: PORTAL_BASE_URL fehlt – Abbruch")
            return 0
        if args.date:
            since = f"{args.date} 00:00:00"
            d = dt.date.fromisoformat(args.date) + dt.timedelta(days=1)
            until = f"{d.isoformat()} 00:00:00"
        else:
            since = "-3 hours"
            until = None
        runs = journal_runs(tenant, since, until)
        if not runs:
            log(f"{tenant}: kein Blog-Lauf im Fenster gefunden")
            return 0
        run = runs[-1]
        state = load_state(tenant)
        if not args.dry_run and run["run_id"] in state.get("reported_runs", []):
            log(f"{tenant}: Lauf {run['run_id']} bereits berichtet – übersprungen")
            return 0
        text, slugs = build_report(tenant, brand, run, base)
        if args.dry_run:
            print("----- DRY RUN (wird NICHT gesendet) -----")
            print(text)
            print("----- Ende DRY RUN -----")
            return 0
        token, chat = admin_target()
        if not token or not chat:
            log("Admin-Ziel nicht konfiguriert (DOCTOR_BOT_TOKEN/ADMIN_CHAT_ID) – kein Versand")
            return 0
        if tg_send(token, chat, text):
            state.setdefault("reported_runs", []).append(run["run_id"])
            state["reported_runs"] = state["reported_runs"][-50:]
            known = set(state.get("reported_slugs", []))
            state["reported_slugs"] = sorted(known | set(slugs))[-200:]
            state["last_report_at"] = dt.datetime.now(BERLIN).isoformat()
            save_state(tenant, state)
            log(f"{tenant}: Bericht an Admin-Chat gesendet (Lauf {run['run_id']})")
        else:
            log(f"{tenant}: Versand fehlgeschlagen – Zustand nicht geschrieben (Retry möglich)")
    except Exception as e:  # noqa: BLE001 – Reporter darf nie eskalieren
        log(f"unerwarteter Fehler: {e}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
