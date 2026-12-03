# Agenten-Änderungen

## 2026-12-03 – Blog und Social

- Was: Öffentlicher Blog (`/blog`, `/blog/[slug]`, RSS, Sitemap, JSON-LD, hreflang), Themen, Qualitäts-Tor, Adapter für Facebook, Instagram, YouTube, LinkedIn, TikTok und Pinterest, Jobs `/api/jobs/blog` und `/api/jobs/social`, Übersicht `/content`. Autoren rotieren zwischen der Liste in `social.json`. Versand standardmäßig aus, Testmodus standardmäßig an.
- Warum: Beiträge sollen ohne manuellen Freigabeschritt entstehen und nur durchgehen, wenn das Tor nichts zu beanstanden hat.
- Wo: `migrations/0021_blog_social.sql`, `lib/caption-gate.ts`, `lib/social-adapters.ts`, `lib/social-service.ts`, `tenants/*/social.json`, `docs/SOCIAL.md`, `docs/CRON-CONTABO.md`, `ops/contabo/crontab.example`.
- Backup: Keine Datenbank, kein DNS, kein Server, keine Vercel-Variablen angefasst. Das Cron-Beispiel ist nicht installiert.
- Freigabe: Keine. Platzhalter und die markierten TODO-Zeilen bleiben beim Eigentümer.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/2

## 2026-12-03 – Cron von Vercel nach Contabo

- Was: Zeitplan aus `vercel.json` entfernt. `/api/jobs/deliver` und `/api/health` prüfen `Authorization: Bearer` gegen `CRON_SECRET` zeitkonstant. Fehlt die Variable, antwortet der Versand mit 503. Beispiel für den Contabo-Cron in `docs/CRON-CONTABO.md` und `ops/contabo/crontab.example`.
- Warum: Keine Vercel-Crons und kein Vercel Pro. Der Hobby-Deploy soll nicht am Minuten-Cron scheitern. Der Aufruf kommt vom Server, nach Freigabe.
- Wo: `vercel.json`, `lib/cron-auth.ts`, `app/api/jobs/deliver/route.ts`, `app/api/health/route.ts`, `docs/CRON-CONTABO.md`, `ops/contabo/crontab.example`, `docs/TENANTS.md`, `docs/UEBERGABE.md`.
- Backup: Keine Datenbank, kein DNS, kein Server, keine Vercel-Einstellungen angefasst. Das Beispiel ist nicht installiert.
- Freigabe: Keine. Firmin hat den Weg entschieden, die Einrichtung am Server bleibt offen.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/1

## 2026-12-03 – Telegram-Nutzername je Mandant

- Was: Öffentlicher Telegram-Nutzername in `tenants/<id>/config.json` (`telegramUsername`). Start-Link liest ihn von dort. Token und Webhook-Geheimnis bleiben Umgebungsvariablen.
- Warum: Der Nutzername ist kein Geheimnis und unterscheidet die Mandanten. Tokens gehören nicht ins Repo.
- Wo: `tenants/adtec/config.json`, `tenants/nhy/config.json`, `app/c/actions.ts`, `lib/tenant.ts`.
- Backup: Keine Datenbank, kein DNS, keine Vercel-Variablen angefasst.
- Freigabe: Keine. Kein Livegang.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/1

## 2026-12-03 – Kern statt Kopie

- Was: Ein Repo mit `TENANT_ID`, Konfiguration und Seeds unter `tenants/<id>/`, gemeinsame Module ohne Mandantennamen. Paketname `portal-core`. Cron in `vercel.json`. Migrationen in Preview aus. Isolationstest und STOP-Tests.
- Warum: Der zweite Mandant war eine Textkopie und hatte französische Elisionsfehler. Jeder Mandant soll aus derselben Vorlage mit eigener Datenbank entstehen.
- Wo: `tenants/`, `lib/tenant.ts`, `scripts/migrate.mjs`, `scripts/prepare-tenant.mjs`, `docs/TENANTS.md`, Migrationskommentare `0002`, `0006`, `0012`–`0014`, `0019`, `0020`.
- Backup: Keine Echtdatenbank angefasst. Bestehende `schema_migrations`-Einträge laufen nicht erneut, weil nur der Dateiname gespeichert wird.
- Freigabe: Keine. Kein Livegang, kein DNS, keine Schlüssel, keine Vercel-Einstellungen.
- Status: Pull Request offen, nicht gemergt. Blockiert für Livegang, solange der Nachweisspeicher in `docs/TENANTS.md` offen ist.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/1
