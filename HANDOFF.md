# Übergabe an Copilot

Dieses Repo ist ohne Datenbank und ohne Vercel lauffähig nur teilweise: `npm install`, `npx tsc --noEmit` und `npm test` funktionieren ohne Zugangsdaten.
`npm run build` und `npm run dev` brauchen eine Postgres-Datenbank (DATABASE_URL, siehe .env.example). Wer keine hat: nur tsc und Tests nutzen.

## Datenbank-Schema
Siehe `migrations/0001`–`0020` und `docs/TENANTS.md`. Neue Migration = nächste Nummer. `schema_migrations` speichert nur den Dateinamen, ohne Prüfsumme: eine schon eingetragene Datei läuft nicht erneut. Wissens-Seeds gehören nach `tenants/<id>/seeds/`, nicht in die gemeinsamen Dateien.

## Stand
- Live auf lw.owona.de: Aufgabenverwaltung (Anfragen), Info-„i"-Fenster, Anhänge, ungelesene Nachrichten, Guide.
- Entwurf, noch NICHT live: App-Bedienung (components/AppEnhance.tsx, MoreButton.tsx, app/loading.tsx, Tab-Leiste in Shell.tsx, public/*.png, Manifest-Shortcuts).
- Offen: Globale/beschränkte Suche, Einladungsrecht für den Bauleiter (siehe PROMPT unten bzw. Chat).

## Arbeitsteilung
Copilot: Code, Tests, Texte FR/EN, Pull Requests.
Prüfung und Deployment: durch den Projektinhaber bzw. Claude (Vercel-Zugang liegt dort, nicht hier).
