#!/usr/bin/env bash
# Run as root on the server from a checkout of this directory. Creates /opt/tenant-reels, a venv, env files with
# empty values (never overwritten), systemd units (NOT enabled, NOT started). Touches nothing of NDASI/OM.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
ROOT=/opt/tenant-reels
mkdir -p "$ROOT"/{app,work,assets/_shared,assets/adtec,assets/nhy} /etc/tenant-reels
install -d -m 700 /etc/portal-cron
rsync -a --delete --exclude tests --exclude .pytest_cache --exclude __pycache__ "$SRC/tenant_reels" "$SRC/fixtures" "$SRC/env" "$SRC/README.md" "$SRC/CHANGELOG.md" "$ROOT/app/"
[ -d "$ROOT/.venv" ] || python3 -m venv "$ROOT/.venv"     # worker is stdlib-only
for t in adtec nhy; do
  f=/etc/tenant-reels/$t.env
  [ -e "$f" ] || { install -m 600 -o root -g root "$SRC/env/$t.env.example" "$f"; }
  chmod 600 "$f"
done
install -m 644 "$SRC/systemd/tenant-reels@.service" "$SRC/systemd/tenant-reels@.timer" "$SRC/systemd/tenant-blog@.service" "$SRC/systemd/tenant-blog@.timer" "$SRC/systemd/tenant-social@.service" "$SRC/systemd/tenant-social@.timer" "$SRC/systemd/tenant-social-report@.service" /etc/systemd/system/
install -D -m 644 "$SRC/../../ops/tenant_social_report.py" /opt/tenant-social-report/tenant_social_report.py
for t in adtec nhy; do
  mkdir -p /etc/systemd/system/tenant-reels@$t.timer.d /etc/systemd/system/tenant-blog@$t.timer.d /etc/systemd/system/tenant-social@$t.service.d
  install -m 644 "$SRC/systemd/slots/$t.conf" /etc/systemd/system/tenant-reels@$t.timer.d/slots.conf
  install -m 644 "$SRC/systemd/slots/blog-$t.conf" /etc/systemd/system/tenant-blog@$t.timer.d/slots.conf
  install -m 644 "$SRC/systemd/tenant-social@.service.d/report.conf" /etc/systemd/system/tenant-social@$t.service.d/report.conf
done
systemctl daemon-reload
echo "deployed; units are not enabled"
