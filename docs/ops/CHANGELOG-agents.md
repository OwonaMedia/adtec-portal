# Agenten-Änderungen

## 2026-12-03 – Kern statt Kopie

- Was: Ein Repo mit `TENANT_ID`, Konfiguration und Seeds unter `tenants/<id>/`, gemeinsame Module ohne Mandantennamen. Paketname `portal-core`. Cron in `vercel.json`. Migrationen in Preview aus. Isolationstest und STOP-Tests.
- Warum: Der zweite Mandant war eine Textkopie und hatte französische Elisionsfehler. Jeder Mandant soll aus derselben Vorlage mit eigener Datenbank entstehen.
- Wo: `tenants/`, `lib/tenant.ts`, `scripts/migrate.mjs`, `scripts/prepare-tenant.mjs`, `docs/TENANTS.md`, Migrationskommentare `0002`, `0006`, `0012`–`0014`, `0019`, `0020`.
- Backup: Keine Echtdatenbank angefasst. Bestehende `schema_migrations`-Einträge laufen nicht erneut, weil nur der Dateiname gespeichert wird.
- Freigabe: Keine. Kein Livegang, kein DNS, keine Schlüssel, keine Vercel-Einstellungen.
- Status: Pull Request offen, nicht gemergt. Blockiert für Livegang, solange der Nachweisspeicher in `docs/TENANTS.md` offen ist.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/1
