#!/usr/bin/env bash
# Run as root on the server from a checkout of this directory. Creates /opt/tenant-reels, a venv, env files with
# empty values (never overwritten), systemd units (NOT enabled, NOT started). Touches nothing of NDASI/OM.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
ROOT=/opt/tenant-reels
mkdir -p "$ROOT"/{app,work,assets/_shared,assets/adtec,assets/nhy} /etc/tenant-reels
rsync -a --delete --exclude tests --exclude .pytest_cache --exclude __pycache__ "$SRC/tenant_reels" "$SRC/fixtures" "$SRC/env" "$SRC/README.md" "$SRC/CHANGELOG.md" "$ROOT/app/"
[ -d "$ROOT/.venv" ] || python3 -m venv "$ROOT/.venv"     # worker is stdlib-only
for t in adtec nhy; do
  f=/etc/tenant-reels/$t.env
  [ -e "$f" ] || { install -m 600 -o root -g root "$SRC/env/$t.env.example" "$f"; }
  chmod 600 "$f"
done
install -m 644 "$SRC/systemd/tenant-reels@.service" "$SRC/systemd/tenant-reels@.timer" /etc/systemd/system/
systemctl daemon-reload
echo "deployed; units are not enabled"
