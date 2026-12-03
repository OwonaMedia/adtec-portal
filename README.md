# Portal-Kern

Gemeinsame Vorlage für die Mandantenportale. Mandant wählen mit `TENANT_ID`, Inhalte unter `tenants/<id>/`. Ablauf, Cron und die offenen Nachweis-Lücken: `docs/TENANTS.md`.

# Limbewood (lw.owona.de)

Planungsportal für das Bauprojekt in Limbe: Aufgaben, Genehmigungen, Budget (XAF), Risiken, Bautagebuch,
Dokumente, Dateianhänge, interne Nachrichten und ein Guide zum lokalen Bauen. Oberfläche auf Französisch und Englisch. Anforderungen: siehe Dokument „Limbewood – Anforderungskatalog“.

## Zugang

- **Konto-Login** mit E-Mail und Passwort (mind. 12 Zeichen, scrypt-Hash). Sitzungen liegen in der Datenbank,
  Cookie ist httpOnly und secure.
- **Einladungslinks:** Der Besitzer erzeugt unter „Team und Einladungen“ pro Rolle einen Link. Der Link gilt einmal,
  läuft ab (1 bis 30 Tage) und lässt sich widerrufen. In der Datenbank steht nur der SHA-256-Hash. Der Klartext-Link
  wird genau einmal angezeigt. **Wer den Link vor dem Ablauf zuerst öffnet, kann ein Konto mit dieser Rolle anlegen.**
  Deshalb nur an die gemeinte Person senden.
- **Erster Besitzer:** In Vercel `ADMIN_EMAIL` und `ADMIN_PASSWORD` (mind. 12 Zeichen) setzen und einmal anmelden.
  Das legt das Besitzerkonto an, solange noch kein Konto existiert. Danach `ADMIN_PASSWORD` aus Vercel entfernen.
- Rate-Limit: 8 Anmeldeversuche pro 15 Minuten, 10 Einladungsversuche pro 15 Minuten (je Client).

## Rollen und Rechte

Die Matrix steht in `lib/roles.ts` und wird im Besitzerbereich angezeigt. Besitzer, Familie, Architekt, Statiker,
Geotechniker/Hydrogeologe, Bauleiter, Gewerke, Berater (Anwalt, Notar, Geometer). Gewerke sehen nur ihre Aufgaben,
Budget sehen nur Besitzer und Bauleiter, Team verwaltet nur der Besitzer. Rechte werden auf dem Server geprüft.

## Einrichtung

1. Postgres bereitstellen (aktuell Neon über Vercel Storage). `DATABASE_URL` wird von der Integration gesetzt.
2. Umgebungsvariablen in Vercel setzen (siehe `.env.example`).
3. Deploy. Beim Build läuft `scripts/migrate.mjs` und wendet `migrations/*.sql` wiederholbar an.
4. Domain `lw.owona.de` ist dem Projekt zugeordnet (CNAME bei Goneo).

Lokal: `npm install`, `.env.local` anlegen, `npm run dev`, Tests mit `npm test`.

## Funktionen

- **Dateianhänge:** PDF, DOCX, JPG, PNG an Aufgaben, Genehmigungen, Risiken, Bautagebuch, Dokumente, Kommentare und
  Nachrichten. Maximal 5 Dateien und 4 MB je Upload. Prüfung von Endung und Dateikopf, Ablage als bytea in der
  Datenbank, Download über `/files/[id]` mit Rechteprüfung. Löschen darf Hochlader oder Besitzer.
- **Nachrichten:** Kanäle (alle, je Rolle), Direktnachrichten, Kommentare an Aufgaben und Genehmigungen.
- **Passwort zurücksetzen:** Der Besitzer erzeugt unter „Team“ einen Link (24 Stunden, einmal nutzbar).
- **Guide:** Recherche vom November 2026 zu Genehmigung, Praxis vor Ort, Grundstückstitel, Kosten, Strom und
  Bau-Apps, mit Quellen. Fristen (45 oder 90 Tage) und Gültigkeit (2 oder 5 Jahre) bei der Gemeinde bestätigen.
- Menü als Hamburger-Menü, Manifest für „Zum Startbildschirm hinzufügen“. Kein Offline-Modus.

## Backup

- `pg_dump "$DATABASE_URL" -Fc -f backup.dump`, Wiederherstellung mit `pg_restore --clean --no-owner -d "$DATABASE_URL" backup.dump`.
- Neon bietet je nach Tarif zusätzlich Point-in-Time-Restore. Anhänge liegen in der Datenbank (Free-Tarif 0,5 GB).

## Datenschutz

Kein Tracking, keine externen Dienste, keine Klar-IPs (nur gekürzter Hash fürs Rate-Limit). Alle Seiten sind
`noindex`, nicht cachebar und senden keinen Referrer. Vercel schreibt eigene Request-Logs mit der URL, ein
Einladungslink ist deshalb nur einmal und befristet nutzbar.

## Noch nicht enthalten

Ungelesen-Markierung und E-Mail-Benachrichtigungen, Offline-Modus, Bearbeiten der Rechtematrix im Browser,
eigene Rolle „Anwalt“ (derzeit unter Berater), Zugriffsprotokoll pro Dokument.
