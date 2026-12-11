# Release-Prozess (Rolling)

Ein Release ist ein Zug, der alle Mandanten nacheinander anfährt: gleicher Code,
gleiche Infrastruktur, getrennte Daten. Die Datenbank-Migration ist dabei ein
bewusster Schritt im Ablauf, kein Nebeneffekt des Builds.

## Ringe

| Ring | Mandant | Zweck |
| --- | --- | --- |
| 0 | Demo (eigener Test-Mandant, noch anzulegen) | Erster Lauf jedes Release, Smoke-Test |
| 1 | ADTEC | Pilot unter den Kunden |
| 2 | NHY | Folgt erst nach fehlerfreier Backzeit in Ring 1 |

Stopp beim ersten Fehler: Schlägt ein Ring fehl, fährt der Zug nicht weiter.
Keine Rollouts am späten Abend oder freitags.

## Ablauf je Mandant

1. **Backup prüfen:** Frischer Dump unter `/root/backups/tenant-pg/<tenant>/`
   (jünger als 24 h; Timer `tenant-pg-backup`, täglich 03:45).
2. **Migration:** `TENANT_ID=<id> npm run release:migrate` mit der `DATABASE_URL`
   des Mandanten. Das Skript prüft den Dump vorher selbst und bricht auf dem
   Server ohne frischen Dump ab.
3. **Smoke/Health:** `/api/health` antwortet, Login-Seite lädt, ein Test-Login
   funktioniert.
4. **Deploy:** Erst nach erfolgreicher Migration wird die App ausgerollt.
5. **Backzeit:** Ring 0 kurz beobachten, Ring 1 mehrere Stunden, dann Ring 2.

Welcher Schema-Stand wo läuft, steht in der Tabelle `schema_migrations`
jeder Mandanten-Datenbank.

## Migration im Build: `MIGRATE_ON_BUILD`

| Wert | Verhalten |
| --- | --- |
| nicht gesetzt | Nur Produktions-Builds migrieren (bisheriges Verhalten, Vercel-Produktion unverändert) |
| `1` | Immer migrieren, auch in Preview/Entwicklung |
| `0` | Nie im Build migrieren (Coolify-Betrieb; Migration nur per `release:migrate`) |

## Expand-only-Regel

Pro Release nur **erweiternde** Schema-Änderungen: Spalten und Tabellen
hinzufügen, nichts löschen, umbenennen oder verschärfen. Der alte Code muss mit
dem neuen Schema laufen können, sonst ist kein Rollback möglich. Aufräumen
(Contract, z. B. alte Spalte löschen) frühestens im übernächsten Release, wenn
alle Mandanten nachweislich auf dem neuen Stand sind.

## Rollback

- **App:** Das Image lässt sich zurückrollen (Coolify/Vercel) – das setzt nur
  den Code zurück, nie die Datenbank.
- **Datenbank:** Es gibt kein automatisches Zurück. Reihenfolge bei Problemen:
  Fix vorwärts, dann Ausgleichs-Migration, als letzter Ausweg den Dump
  wiederherstellen.

## Grundregel: Infrastruktur rollt, Inhalt nicht

Ein Release ändert Code, statische Seiten und Konfiguration aller Mandanten.
Inhalte (Blogbeiträge, Reel-Themen und -Texte, Medien, Kundendaten) sind nie
Teil eines Release; sie ändern sich nur über CMS und Jobs, je Mandant getrennt.

## Neuer Mandant

Wie ein weiterer Mandant ins System kommt (Ordner, Datenbank, Backup,
Coolify-App, Ring-Zuordnung), steht in
[`docs/ops/neuer-mandant.md`](neuer-mandant.md).
