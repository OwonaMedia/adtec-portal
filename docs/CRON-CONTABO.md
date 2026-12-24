# Cron auf dem Contabo-Server

Entscheidung: keine Vercel-Crons und kein Vercel Pro. `vercel.json` enthält keinen Zeitplan. Die Aufrufe kommen von cron auf dem Contabo-Server.

**Am Server wird nichts eingerichtet, solange Firmin das nicht freigibt.** Die Datei `ops/contabo/crontab.example` ist nur das Beispiel. Sie wird von diesem Repo nicht installiert, und hier wird kein Server, kein DNS und keine Vercel-Einstellung angefasst.

Für den Social-Job gibt es inzwischen den gebauten systemd-Weg (Repo `workers/tenant-reels/systemd/`): `tenant-social@.service` + `tenant-social@.timer` (alle 15 Minuten, Muster wie `tenant-blog@`), dazu der Fehler-Reporter (`tenant-social-report@.service` + Drop-in `report.conf`, Skript `ops/tenant_social_report.py`). `deploy.sh` installiert diese Einheiten deaktiviert und startet nichts. Aktivierung ist ein eigener Freigabe-Schritt je Mandant (siehe „Ablauf" unten und `docs/SOCIAL.md`).

## Endpunkte

Die Adressen sind aus dem Internet erreichbar. Der Aufruf braucht den Header `Authorization: Bearer` und den Wert von `CRON_SECRET`.

- `POST` oder `GET /api/jobs/deliver` stellt wartende Telegram- und Messenger-Nachrichten sowie Personal-Antworten zu. Das sind Nachrichten an Endkunden.
- `GET /api/health` liest nur Zähler: Datenbank erreichbar, Zahl und Alter wartender Nachrichten, unbeantwortete Zustellungen. Keine Namen, keine Telefonnummern, keine Nachrichtentexte.
- `POST` oder `GET /api/jobs/blog` erzeugt aus dem nächsten offenen Thema einen Blogartikel und die Social-Texte. Ohne Modellanbieter tut der Job nichts und antwortet mit 200.
- `POST` oder `GET /api/jobs/social` prüft die Warteschlange und versendet fällige Beiträge. `SOCIAL_TEST_MODE` ist standardmäßig an: dann wird nichts nach außen geschickt. Siehe `docs/SOCIAL.md`.
- `GET /api/reels/next` und `POST /api/reels/:id/result` gehören dem Reel-Worker auf diesem Server. Er rendert mit ffmpeg und ruft die API selbst. Das Portal rendert nicht, und das Crontab-Beispiel hat dafür keine Zeile. `REELS_ENABLED` ist standardmäßig aus, `REELS_TEST_MODE` standardmäßig an. Siehe `docs/REELS.md`. Dasselbe `CRON_SECRET`. Fehlt es, antworten auch diese Pfade mit 503.

`CRON_SECRET` ist eine Umgebungsvariable je Mandant (eigenes Vercel-Projekt, eigener Wert). Sie steht nicht im Repo. Fehlt sie, antworten `/api/jobs/deliver`, `/api/jobs/blog` und `/api/jobs/social` mit 503 und senden nichts. Ein falscher oder fehlender Header antwortet mit 401. Der Vergleich hasht beide Seiten und nutzt einen zeitkonstanten Vergleich, damit die Länge des Geheimnisses nicht aus der Laufzeit folgt.

## Warum der Health-Check nicht öffentlich ist

Ein Check ohne Personendaten dürfte öffentlich sein. Dieser Check hat keine Personendaten, aber er öffnet bei jedem Aufruf die Datenbank und nennt den Versandstau. Eine offene Adresse würde diese Lesezugriffe jedem ermöglichen. Deshalb gilt dasselbe Geheimnis wie für den Versand. Contabo sendet den Header mit. Ein leerer öffentlicher Lebenszeichen-Pfad ist nicht angelegt.

## Geheimnis auf dem Server

Pro Mandant eine Datei außerhalb des Repos, zum Beispiel `/etc/portal-cron/<id>.env`. Inhalt nur eine Zeile `CRON_SECRET=` und der Wert, der in der Vercel-Umgebung desselben Mandanten steht. Rechte `chmod 600`, Besitzer root. Die Datei nicht ins Repo, nicht ins Log, nicht mit `set -x` und nicht mit `curl -v` ausgeben. Das Beispiel im Crontab nennt nur `${CRON_SECRET}`.

## Ruhezeit

Die Ruhezeit 00:30–07:00 CET gilt nur für einen Job, der Nachrichten an Endkunden sendet. `/api/jobs/deliver` tut das, deshalb lässt das Beispiel diesen Aufruf in dem Fenster aus (kein Lauf von 00:30 bis 06:59 CET, nächster Lauf 07:00). `/api/health` sendet keine Nachricht, deshalb läuft er auch in der Ruhezeit, alle 5 Minuten. `/api/jobs/blog` und `/api/jobs/social` schicken keine Chat-Nachricht an Endkunden. Der Blog läuft einmal am Tag zur Uhrzeit `blogSlot` in `tenants/<id>/social.json`: ADTEC 07:45, NHY 08:35, `Europe/Berlin`. Das Crontab-Beispiel nutzt `CRON_TZ=CET`, das im Winter dieselbe Uhr zeigt. Die systemd-Timer `tenant-blog@` nutzen `Europe/Berlin`. Social läuft weiter alle 15 Minuten. Ob ein Social-Beitrag wirklich rausgeht, entscheiden die Sendezeiten in `postingSlots` und die Schalter in `docs/SOCIAL.md`. Die Reel-Slots stehen in `reels.json` und in den systemd-Drop-ins: ADTEC 10:30 und 18:00, NHY 11:30 und 21:00. Es ist keine weitere Zeitregel ergänzt. `CRON_TZ=CET` setzt die genannten Uhrzeiten auf diesen Namen.

## Ablauf, wenn die Freigabe da ist

1. `CRON_SECRET` im Vercel-Projekt des Mandanten setzen. Nicht hier.
2. Dieselbe Datei auf dem Server anlegen, `chmod 600`.
3. Log-Verzeichnis anlegen, zum Beispiel `/var/log/portal-cron/`.
4. Die Zeilen aus `ops/contabo/crontab.example` prüfen und erst dann in die Crontab des Servers übernehmen.
5. Einmal von Hand aufrufen und nur den HTTP-Status lesen. 401 heißt falscher Header, 503 ohne Körper `unavailable` heißt fehlende Variable.

Für Social stattdessen der systemd-Weg (je Mandant ein eigener Freigabe-Schritt):

1. Social-Zugangsdaten und `SOCIAL_*_ENABLED` in der App-Umgebung des Mandanten eintragen (heute stehen sie nur in den Worker-Umgebungen) und die `TODO_`-Platzhalter in `tenants/<id>/social.json` durch die echten Handles/IDs ersetzen.
2. `workers/tenant-reels/deploy/deploy.sh` ausführen (installiert die Social-Einheiten deaktiviert, startet nichts).
3. Timer je Mandant aktivieren: `systemctl enable --now tenant-social@<id>.timer`.
4. Einen Lauf im Journal prüfen (`tenant-social@<id>.service`: HTTP 200). Echtes Posten erst mit Stufe 2 (Testmodus aus) als eigene Freigabe.
