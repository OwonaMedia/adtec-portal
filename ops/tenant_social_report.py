#!/usr/bin/env python3
"""Tenant-Social-Reporter.

Prueft nach jedem tenant-social@<tenant>-Lauf das Journal und schickt NUR bei
einem echten Fehler EINEN kurzen Bericht in einfacher deutscher Sprache an den
zentralen ADMIN-Chat (gleiche Quelle wie der Blog-Reporter: ADMIN_CHAT_ID in
/opt/social-campaign/doctor_bot.py, Token DOCTOR_BOT_TOKEN in
/opt/social-campaign/.env). NIEMALS an Mandanten-/Kunden-Chats.

Verdrahtung (Repo: workers/tenant-reels/systemd/):
  - Drop-in tenant-social@.service.d/report.conf: ExecStartPost=-... (jeder Lauf)
    und OnFailure=tenant-social-report@%i.service (Transportschaden).
  - Erfolg bleibt still: kein Bericht, keine Meldung.

Echter Fehler heisst: kein Ergebnis im Journal, HTTP-Code != 200 oder der Job
antwortet mit ok=false / einem error-Feld. Normale Job-Ergebnisse (Warteschlange
leer, Beitraege nur geprueft statt faellig, Plattformen nicht konfiguriert)
sind KEIN Fehler und bleiben still.

Idempotenz: Zustandsdatei je Mandant (/var/lib/tenant-social-report/<tenant>.json)
mit der Lauf-ID (Journal-Zeitstempel des Lauf-Starts) des zuletzt berichteten
Fehlers; derselbe Lauf wird nie zweimal gemeldet (ExecStartPost + OnFailure
koennen beide ausloesen). Reporter-Fehler enden immer mit Exit 0.
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import urllib.request
import urllib.error
from zoneinfo import ZoneInfo

BERLIN = ZoneInfo("Europe/Berlin")
STATE_DIR = "/var/lib/tenant-social-report"
SOCIAL_ENV = "/opt/social-campaign/.env"
DOCTOR_BOT = "/opt/social-campaign/doctor_bot.py"
UA = {"User-Agent": "tenant-social-report/1.0"}
RUN_LINE = re.compile(r"social job HTTP (\d{3}|) body: (.*)$")


def log(msg: str) -> None:
    print(f"[tenant-social-report] {msg}", flush=True)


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


def journal_runs(tenant: str, since: str) -> list[dict]:
    """Laeufe des Social-Jobs seit `since`: [{run_id, http, body}] aus dem Journal."""
    cmd = ["journalctl", "-u", f"tenant-social@{tenant}.service",
           "--since", since, "-o", "json", "--no-pager"]
    try:
        raw = subprocess.run(cmd, capture_output=True, text=True, timeout=60).stdout
    except Exception as e:  # noqa: BLE001
        log(f"journalctl fehlgeschlagen: {e}")
        return []
    runs: list[dict] = []
    current: dict | None = None
    for line in raw.splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        msg = entry.get("MESSAGE", "")
        ts = entry.get("__REALTIME_TIMESTAMP")
        if "Invoked" in msg or msg.startswith("Starting"):
            current = {"run_id": str(ts), "http": None, "body": None}
            runs.append(current)
        m = RUN_LINE.search(msg)
        if m:
            if current is None:
                current = {"run_id": str(ts), "http": None, "body": None}
                runs.append(current)
            current["http"] = int(m.group(1)) if m.group(1) else None
            body_text = m.group(2).strip()
            try:
                current["body"] = json.loads(body_text) if body_text else None
            except ValueError:
                current["body"] = None
    return runs


def run_error(run: dict | None) -> list[str]:
    """Einfache Saetze bei echtem Fehler, sonst leere Liste. Rohwerte nur ins Log."""
    if run is None:
        return ["Vom Social-Lauf wurde kein Ergebnis gefunden."]
    log(f"Rohwerte Lauf: http={run.get('http')} body={run.get('body')}")
    if run.get("http") is None:
        return ["Der Social-Lauf ist ohne Ergebnis zu Ende gegangen."]
    if run.get("http") != 200:
        return ["Der Social-Lauf ist mit einem Fehler zu Ende gegangen."]
    body = run.get("body") or {}
    if body.get("ok") is False or body.get("error"):
        return ["Beim Versand der Beiträge gab es ein Problem."]
    return []


def load_state(tenant: str) -> dict:
    try:
        with open(os.path.join(STATE_DIR, f"{tenant}.json"), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def save_state(tenant: str, state: dict) -> None:
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
        with open(os.path.join(STATE_DIR, f"{tenant}.json"), "w", encoding="utf-8") as fh:
            json.dump(state, fh)
    except OSError as e:
        log(f"Zustand nicht schreibbar: {e}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("tenant")
    ap.add_argument("--since", default="-20min")
    args = ap.parse_args()
    tenant = args.tenant

    runs = journal_runs(tenant, args.since)
    last = runs[-1] if runs else None
    reasons = run_error(last)
    if not reasons:
        log(f"{tenant}: letzter Lauf ohne echten Fehler, kein Bericht.")
        return 0

    state = load_state(tenant)
    if last is not None and state.get("reported_run_id") == last.get("run_id"):
        log(f"{tenant}: Fehler dieses Laufs wurde schon gemeldet, kein Doppel-Bericht.")
        return 0

    token, chat = admin_target()
    if not token or not chat:
        log(f"{tenant}: Admin-Ziel nicht konfiguriert, Bericht nicht gesendet.")
        return 0

    name = tenant.upper()
    text = (f"Social-Beiträge bei {name}: Es gab ein Problem.\n"
            + "\n".join(reasons)
            + "\nDu musst nichts tun.")
    if tg_send(token, chat, text):
        log(f"{tenant}: Fehler-Bericht an den Admin-Chat gesendet.")
        if last is not None:
            state["reported_run_id"] = last.get("run_id")
            save_state(tenant, state)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # noqa: BLE001 - Reporter darf nie fehlschlagen
        log(f"Reporter-Fehler (ignoriert): {e}")
        sys.exit(0)
