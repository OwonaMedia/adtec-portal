#!/usr/bin/env bash
# Sicherung und Wiederherstellung gegen eine Wegwerf-Datenbank pruefen (nur Test; Echtdaten nur nach Freigabe).
set -euo pipefail
: "${DATABASE_URL:?}"
BASE="${DATABASE_URL%/*}"; TMP="restore_check_$$"
pg_dump --format=custom "$DATABASE_URL" > "/tmp/$TMP.dump"
psql -q "$BASE/postgres" -c "create database $TMP"
trap 'psql -q "$BASE/postgres" -c "drop database if exists $TMP"; rm -f "/tmp/$TMP.dump"' EXIT
pg_restore --no-owner -d "$BASE/$TMP" "/tmp/$TMP.dump"
for t in users codes consent_events redemptions; do
  a=$(psql -tA "$DATABASE_URL" -c "select count(*) from $t"); b=$(psql -tA "$BASE/$TMP" -c "select count(*) from $t")
  [ "$a" = "$b" ] && echo "OK $t $a" || { echo "ABWEICHUNG $t $a/$b"; exit 1; }
done
