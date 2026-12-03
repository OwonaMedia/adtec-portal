# Übergabe an die nächste Umgebung

Lies zuerst: `docs/TENANTS.md`, `HANDOFF.md`, `docs/Recherche_Stand.md`, das Dossier unter `tenants/<id>/docs/`.

- Stack: Next.js + Postgres. Gemeinsame Migrationen `migrations/0001`–`0020`, danach Seeds aus `tenants/<TENANT_ID>/seeds/` (`node scripts/migrate.mjs`). `schema_migrations` merkt sich nur den Dateinamen.
- Build: `TENANT_ID` ist Pflicht. `npm run build` kopiert `tenants/<id>/public` nach `public/`, migriert nur bei gesetzter `DATABASE_URL` und nur wenn `VERCEL_ENV` leer oder `production` ist. Preview migriert nicht.
- Tests: `npm test`, `npm run test:db` (lokale Postgres, erfundene Daten), `npx tsc --noEmit`.
- Env-Variablen: `.env.example` und `docs/TENANTS.md` (`TENANT_ID`, `DATABASE_URL`, `CRON_SECRET`, Bot-Tokens). Nie Secrets ins Repo. Nie Kundennamen oder Telefonnummern in Konfiguration, Seeds oder Logs.
- Cron: `vercel.json` ruft `GET /api/jobs/deliver` jede Minute und `GET /api/health` alle 5 Minuten auf, mit `Authorization: Bearer $CRON_SECRET`. Hobby-Tarif lehnt das ab (einmal täglich); Pro erlaubt eine Minute. Quelle und Stand in `docs/TENANTS.md`.
- Vercel hat kein dauerhaftes Dateisystem: Datenbank und Fotos (bytea) liegen beim Betreiber, je Mandant getrennt.
- Freigabe für einen Livegang ist hier nicht erteilt. Anwaltsprüfung fehlt. Impressum und Datenschutz bleiben Platzhalter.
- Alle Geschäftswerte (Zahlungskonto, Provision, Rabatt, Empfänger) sind Demo-Werte.
- Quellen zu Kamerun-Recht, Bau und Zahlungsanbietern sind nicht verifiziert.
