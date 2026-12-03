# Übergabe

Der Kern ist ein Repository. `TENANT_ID` wählt `tenants/<id>/`. Mandanten sind `adtec` und `nhy`. Jeder hat ein eigenes Vercel-Projekt und eine eigene Contabo-Postgres. Die Beschreibung des Systems steht in `docs/TENANT-SYSTEM-PROMPT.md`, der Betrieb in `docs/TENANTS.md`.

`npm install`, `npx tsc --noEmit` und `npm test` laufen ohne Zugangsdaten. `npm run build` und `npm run dev` brauchen `DATABASE_URL` und `TENANT_ID`.

## Schema

Migrationen `migrations/0001` bis `migrations/0024`. Eine neue Datei bekommt die nächste Nummer. `schema_migrations` speichert nur den Dateinamen. Eine schon eingetragene Datei läuft nicht erneut. Wissens-Seeds gehören nach `tenants/<id>/seeds/`.

## Betrieb

Keine Vercel-Crons. Das Beispiel `ops/contabo/crontab.example` ist nicht installiert. Blog: adtec 07:45, nhy 08:35 `Europe/Berlin`. Reels: adtec 10:30 und 18:00, nhy 11:30 und 21:00. Die Reel-Timer werden deaktiviert installiert und bleiben im Testmodus, bis die Produktion `REELS_ENABLED=1` und `REELS_TEST_MODE=0` setzt. Die Vorgaben im Code bleiben aus und Testmodus an.

Freigaben erteilt Firmin (Salomon Firmin Owona). Impressum bleibt unverändert. Die Compliance-Vorlagen 01, 04, 05 und 06 fehlen und werden nicht erfunden.
