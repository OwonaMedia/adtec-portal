# Portal-Kern

Gemeinsame Vorlage für die Mandantenportale. `TENANT_ID` wählt `tenants/<id>/`. Jeder Mandant ist ein eigenes Vercel-Projekt mit eigener Contabo-Postgres (`sslmode=require`) und eigenen Kanal- und Cron-Geheimnissen. Die Architektur steht in `docs/TENANT-SYSTEM-PROMPT.md`. Betrieb, Cron und offene Nachweise: `docs/TENANTS.md`.

## Zugang

- Konto-Login mit E-Mail und Passwort (mindestens 12 Zeichen, scrypt-Hash). Sitzungen liegen in der Datenbank. Das Cookie ist httpOnly und secure.
- Einladungslinks: Der Besitzer erzeugt unter Team je Rolle einen Link. Der Link gilt einmal, läuft ab und lässt sich widerrufen. In der Datenbank steht nur der SHA-256-Hash. Der Klartext wird genau einmal angezeigt.
- Erster Besitzer: `ADMIN_EMAIL` und `ADMIN_PASSWORD` (mindestens 12 Zeichen) in der Umgebung des Mandanten setzen und einmal anmelden. Danach `ADMIN_PASSWORD` entfernen.
- Rate-Limit: 8 Anmeldeversuche und 10 Einladungsversuche je 15 Minuten.

## Rollen

Die Matrix steht in `lib/roles.ts`. Rechte werden auf dem Server geprüft. Neue Kundennummern nutzen `customerNoPrefix` aus der Mandantenkonfiguration. Schon vergebene Nummern bleiben gültig.

## Einrichtung

1. Postgres des Mandanten bereitstellen. `DATABASE_URL` mit `sslmode=require`.
2. Umgebungsvariablen im Vercel-Projekt dieses Mandanten setzen (siehe `.env.example`). Keine Geheimnisse ins Repo.
3. `TENANT_ID=<id> npm run build`. Beim Build läuft `scripts/migrate.mjs`, wenn die Umgebung das erlaubt. Der Release-Ablauf (Ringe, Migration als eigener Schritt per `npm run release:migrate`) steht in `docs/ops/release-prozess.md`.
4. Cron erst nach Freigabe, Beispiel `docs/CRON-CONTABO.md`. Keine Vercel-Crons.

Lokal: `npm install`, `.env.local` anlegen, `TENANT_ID=adtec npm run dev`, Tests mit `TENANT_ID=adtec npm test`.

## Funktionen

- Dateianhänge als bytea, Download über `/files/[id]` mit Rechteprüfung.
- Nachrichten: Kanäle, Direktnachrichten, Kommentare.
- Blog, Social und Reels wie in `docs/SOCIAL.md` und `docs/REELS.md`.
- Passwort zurücksetzen: der Besitzer erzeugt einen einmaligen Link.

## Backup

`pg_dump "$DATABASE_URL" -Fc -f backup.dump`. Wiederherstellung mit `pg_restore --clean --no-owner -d "$DATABASE_URL" backup.dump`. Anhänge liegen in der Datenbank.
