# Go-Live-Checkliste, Rollback, Vertragsende (ADTEC) – Entwurf

Status: **Blockiert – kein Livegang.** Kein Punkt gilt als erfüllt ohne Nachweis (Spalte „Nachweis").

## Architektur-Befund Mandantentrennung
Das System hat keine Mandantenspalte. Trennung = eine eigene Datenbank, eigene Secrets und eigene Domain pro Mandant (hier nur ADTEC). Ein Cross-Tenant-Test im Code ist daher nicht sinnvoll; nachzuweisen ist stattdessen: ADTEC-Deployment nutzt keine DB, Secrets oder Bot-Tokens eines anderen Mandanten. Kundentrennung innerhalb ADTEC (Client sieht nur eigene Daten) ist getestet (`npm run test:db`).

## Checkliste
| Punkt | Status | Nachweis |
|---|---|---|
| Gültige Freigabe (Mandant, Aktion, Umgebung, Kostenobergrenze, Name/Rolle, Kanal) | offen | – |
| Anwaltsprüfung Datenschutz/Einwilligung/AVV/Übermittlung | offen | – |
| Bot-Zugangsdaten im Secret-Manager (nie im Chat/Repo) | offen | – |
| Eigene DB/Secrets/Domain für ADTEC bestätigt | offen | – |
| Cron für `/api/jobs/deliver` mit `CRON_SECRET` | offen | – |
| Backup-Test | erfüllt (Test-DB) | `scripts/backup-test.sh` |
| Restore auf Produktivsystem getestet | offen | – |
| Monitoring/Alarm (Job-Fehler, 5xx, Backlog Outbox) | offen | – |
| Nachweisspeicher für `evidence_ref` inkl. Löschfristen | offen | Fristen anwaltlich |
| Provision, Rabatt, Berichtsempfänger, Kontaktdaten | offen | Kundenangabe |
| Zahlungsanbieter-Konto (Kunde als Inhaber) | offen | – |

## Rollback (Entwurf)
1. Cron deaktivieren, Bot-Webhooks entfernen (`deleteWebhook` bzw. Meta-Abo aus).
2. Vor jedem Deployment `pg_dump`; bei Fehler Wiederherstellung aus diesem Dump.
3. Migrationen sind nur vorwärts; Rollback der App = vorherige Version + DB-Dump.
4. Append-only-Tabellen (Einwilligungen, Audit, Einlösungen) nie manuell ändern.

## Vertragsende (Entwurf; Fristen offen)
1. Export aller Mandantendaten (Dump + Dokumente) an den Verantwortlichen.
2. Schlüssel/Bot-Tokens widerrufen, Webhooks und Cron entfernen.
3. Löschung innerhalb [X] Tagen, Backups nach [Frist] – Werte anwaltlich/vertraglich festlegen.
4. Löschprotokoll ohne personenbezogene Inhalte aufbewahren.
Hinweis: Append-only-Trigger verhindern Löschung; ein Löschlauf braucht eine bewusst freigegebene Datenbankmigration oder das Verwerfen der gesamten Mandanten-DB.

## Freigabe (im Chat am 2026-12-02, Kanal: Chat)
- Mandant: ADTEC Construction · Aktion: Livegang auf adtec.ndasi.com inkl. DNS und Bot-Anbindung
- Umgebung: Vercel (App), Fotos/Datenbank auf Contabo · Kostenobergrenze: 1 €
- Freigebender: Owona Media (Eigentümer)
- Anwaltsprüfung: vom Eigentümer bewusst übersprungen (Risiko beim Eigentümer; nicht als erfüllt zu werten)
- Zahlungskonto und Geschäftswerte: zunächst Demo-Werte
- Umsetzung offen: Zugriff auf Vercel/DNS/Contabo und Bot-Zugangsdaten (Secret-Manager) fehlen mir in dieser Umgebung.
