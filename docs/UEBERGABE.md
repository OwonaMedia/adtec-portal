# Übergabe an die nächste Umgebung (z. B. Grok)

Lies zuerst: `ADTEC.md`, `HANDOFF.md`, `docs/Golive_Rollback_Vertragsende.md`, `docs/Recherche_Stand.md`.

- Stack: Next.js + Postgres (Migrationen `migrations/0001`–`0018`, `node scripts/migrate.mjs`).
- Tests: `npm test`, `npm run test:db` (braucht `DATABASE_URL` auf eine Test-DB), `npx tsc --noEmit`.
- Env-Variablen: siehe `.env.example` und `ADTEC.md` (u. a. `DATABASE_URL`, `CRON_SECRET`, Bot-Tokens). Nie Secrets ins Repo.
- Cron (mit `Authorization: Bearer $CRON_SECRET`): `POST /api/jobs/deliver` jede Minute, `GET /api/health` alle 5 Min.
- Vercel hat kein dauerhaftes Dateisystem: Datenbank und Fotos (bytea) liegen auf Contabo.
- Freigabe: im Chat vom Eigentümer Owona Media erteilt (ADTEC, Livegang adtec.ndasi.com, Vercel + Contabo, max. 1 €). Anwaltsprüfung übersprungen = nicht erfüllt.
- Alle Geschäftswerte (Zahlungskonto, Provision, Rabatt, Empfänger) sind Demo-Werte; das Impressum hat Platzhalter (Anschrift, RCCM).
- Quellen zu Kamerun-Recht, Bau und Zahlungsanbietern sind nicht verifiziert.
