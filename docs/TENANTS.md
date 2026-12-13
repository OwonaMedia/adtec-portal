# Kern und Mandanten

Dieses Repo ist die versionierte Vorlage (Rohling). Jeder Mandant ist ein eigenes Vercel-Projekt aus demselben Repo, mit eigener `DATABASE_URL`, eigenem Datenbankbenutzer und eigenen Schlüsseln. Es gibt keine gemeinsame Tabelle für Mandantendaten. `TENANT_ID` wählt den Ordner `tenants/<id>/`. Fehlt sie oder ist der Ordner unbekannt, bricht der Build ab.

## Was zum Kern gehört

Dashboard, Aufgaben, Genehmigungen, Budget, Risiken, Bautagebuch, Dokumente, Nachrichten, Team, Codesystem, Assistent, Telegram-, Messenger- und WhatsApp-Bot, Versandjob. Der Bot-Code ist gemeinsam. Token und Webhook-Geheimnis stehen nur in den Umgebungsvariablen des jeweiligen Projekts, nie in Git. Der öffentliche Telegram-Nutzername steht als `telegramUsername` in der Mandantenkonfiguration. Der Messenger-Seitenname bleibt der Variablenname `MESSENGER_PAGE_USERNAME`.

## Was zum Mandanten gehört

`tenants/<id>/config.json`: Anzeigename, Firma, Domain, Farben, aktive Module, Rollen-Overrides, öffentlicher Telegram-Nutzername, Messenger-Variablenname, alle abweichenden Texte auf Englisch und Französisch. `tenants/<id>/social.json`: Plattformen, Sprachen, Ton, Hashtags, Kategorien, Link-Regel, Autoren, KI-Hinweis und Sendezeiten. `tenants/<id>/reels.json`: Reel-Plattformen, Sendezeiten, Szenen, Stock-Suchen und KI-Hinweise. Der Versand bleibt an `REELS_ENABLED` gebunden. Auch dort keine Telefonnummern, keine E-Mail-Adressen und keine Token, nur Variablennamen. Französisch steht als fertiger Satz in der Datei. Ein Name, der mit einem Konsonanten beginnt, darf nicht per Ersetzung hinter `qu'` oder `d'` geraten; der Lader lehnt das ab.

`tenants/<id>/public/`: Logo, CSS, Landing, Blog, Impressum, Robots, Sitemap. `scripts/prepare-tenant.mjs` kopiert das nach `public/` und löscht vorher die Kopie des vorigen Mandanten. Die Datenschutzseiten `public/privacy.html` und `public/privacy-fr.html` sind gemeinsam und bleiben Platzhalter. Impressum und Datenschutz sind Entwürfe mit sichtbaren Platzhaltern. Hier werden keine Rechtstexte ergänzt. Kontaktangaben aus der bestehenden Website liegen nur in diesen HTML-Dateien, nicht in `config.json` und nicht in Seeds.

`tenants/<id>/seeds/`: Wissens-Seeds. `tenants/<id>/docs/`: Dossier und Projektkarte.

Neue Kundennummern nutzen `customerNoPrefix` aus `config.json`. ADTEC bleibt `ADT`. NHY vergibt ab jetzt `NHY`. Schon vergebene Nummern, auch `ADT-` auf der NHY-Datenbank, bleiben stehen. Der Assistent erkennt das aktuelle Präfix und die Liste `legacyCustomerNoPrefixes`. Die Spalten-Vorgabe aus Migration `0016` wird nicht mehr benutzt, sobald das Konto die Nummer selbst setzt.

## Neuen Mandanten anlegen

1. Ordner `tenants/<id>/` mit `config.json`, `public/` und `seeds/` anlegen. `<id>` ist kleingeschrieben, beginnt mit einem Buchstaben. Keine Telefonnummern, keine Kundennamen, keine Ausweisdaten, keine Tokens in Konfiguration, Seeds oder Logs. Testdaten bleiben erkennbar erfunden (`example.test`).
2. Texte in `en` und `fr` vollständig schreiben, nicht aus einem anderen Mandanten ersetzen.
3. Eigenes Vercel-Projekt, eigene Datenbank, eigener Datenbankbenutzer mit Rechten nur auf diese Datenbank, eigene `TENANT_ID`, `DATABASE_URL` und Bot-Geheimnisse. Kein gemeinsames `.env`.
4. `TENANT_ID=<id> npm run build` und `TENANT_ID=<id> npm test`.
5. Cron erst nach dem Plan prüfen (unten). Livegang, DNS, neue Schlüssel und Echtdaten bleiben freigabepflichtig. Bis die offenen Nachweislücken unten geschlossen sind: blockiert, kein Livegang.

## Texte und Bilder der Webseite ändern (Owner)

Der Owner ändert unter `/site` die Texte (Englisch und Französisch), die Bilder und Titel und Beschreibung der Seiten Home, Services, Projects, FAQ, About und Contact. Die Originale bleiben unverändert in `tenants/<id>/public/`. Eine Änderung steht als Zeile in `site_content` (Migration `0025`), eine Zeile löschen ("Zurück zum Original") stellt das Original wieder her.

Die Seiten laufen über die Route `/site-page/<seite>` (Rewrites in `next.config.mjs`). Sie liest das Original, setzt die Zeilen aus `site_content` ein und liefert das HTML mit `s-maxage=60`. Eine Änderung ist deshalb nach etwa einer Minute sichtbar. Fehlt die Datenbank oder schlägt die Abfrage fehl, kommt das Original.

Zusätzlich kann der Owner unter `/site` pro Seite freie Module anlegen (`site_blocks`, Migration `0030`): Text (Titel + Text), Bild mit Titel und Text oder nur Bild (Titel als Bildunterschrift). Module sind eigene Abschnitte, keine Plätze im Original: `renderPage` hängt die sichtbaren Module in der gewählten Reihenfolge ans Ende des Seiteninhalts (vor die Fusszeile). Im Editor lassen sie sich bearbeiten, hoch/runter sortieren, ein-/ausblenden und löschen (nur die Block-Zeile; das Bild bleibt in `media_assets`). Titel und Text gibt es auf Englisch und Französisch wie bei den Plätzen, inklusive Auto-Übersetzung, wenn nur eine Sprache geändert wird; der Alternativtext ist einsprachig. Ohne Modul-Zeilen sehen die Seiten aus wie bisher, und ein Datenbankfehler zeigt weiterhin das Original. Jede Aktion steht im `audit_log` (`site_block_add`, `site_block_edit`, `site_block_delete`, `site_block_toggle`, `site_block_move`).

Website-Stil: Der Owner wählt unter `/site` ganz oben einen von 6 Stilen für alle 6 Seiten zugleich: Klassisch (heutiges Aussehen), Nordisch Klar, Mitternacht Elegant, Terrakotta Editorial, Baustelle Bold, Mono Schlicht. Die Wahl steht als Zeile `key = 'theme'` in `site_settings` (Migration `0026`), jede Änderung steht im `audit_log` (`site_theme`). Die Stile sind gemeinsamer Kern-Code in `lib/site-themes.ts` (Override-Blöcke nach dem Vorbild des angehängten Override-Blocks im Mandanten-CSS) und werden über die Route `/theme/<stil>` als CSS ausgeliefert. `renderPage` hängt den Link hinter das Mandanten-CSS und setzt die `theme-color`. Fehlt die Zeile oder ist der Wert ungültig, gilt Klassisch. Jeder Mandant hat seine eigene Datenbank und damit seine eigene Stil-Wahl. Die Schriften bleiben bei allen Stilen DM Sans/Manrope: Die CSP der öffentlichen Seiten erlaubt nur `style-src 'self'` und `font-src 'self' data:`, externe Google Fonts würden blockiert. Der Blog bekommt den Stil ebenfalls: Das Blog-Layout lädt dasselbe Theme-CSS, und die `:root`-Zeile am Ende jedes Stils (`--bg`/`--card`/`--accent`) färbt den Blog (`globals.css`). Impressum und Datenschutz laufen nicht über `/site-page` und bekommen den Stil nicht.

Blog: Der Owner legt unter `/site/blog` neue Beiträge an, veröffentlicht Entwürfe, archiviert veröffentlichte Beiträge und stellt archivierte wieder her (Server Actions in `app/site/blog/actions.ts`, Kern in `lib/blog-admin.ts`). Archivieren ist ein Status (`archived` in `blog_posts`, Migration `0027`), kein Löschen. Ein Beitrag hat je eine Zeile für EN und FR (gleicher Slug); Titel, Kurzbeschreibung und Text gibt der Owner auf Englisch ein, Französisch wird bei Bedarf automatisch übersetzt (DeepSeek, wie bei `/site`), das Titelbild ist eines für beide Sprachen (Upload in `media_assets`, ausgeliefert über `/media/<id>`). Dazu wählt er eine Kategorie und optional ein passendes Angebot: Die Leistungen kommen aus der Services-Seite des Mandanten (`listServices` liest die `.service-card`-Blöcke) und erscheinen als Karte in der Mitte des Artikels (`insertServiceCard`). Jede Aktion steht im `audit_log` (`blog_created`, `blog_updated`, `blog_published`, `blog_archived`, `blog_restored`). Die automatischen Beiträge laufen weiter über `/content` und das Gate; manuelle Beiträge gehen nicht durch das Gate.

Ein Platz hat einen Schlüssel aus dem Originaltext (Text, Bildadresse). Ändert jemand den Originaltext in `tenants/<id>/public/`, gehört die alte Änderung zu einem Platz, den es nicht mehr gibt, und bleibt wirkungslos. Gleiche Texte auf einer Seite sind ein Platz (zum Beispiel eine Menüzeile). Geändert werden nur Elemente mit `data-fr` ohne Unterelemente, Bilder (`<img>`), `<title>` und `<meta name="description">`. Bilder kommen als JPG, PNG oder WebP bis 3,5 MB in `media_assets` und werden über `/media/<id>` ausgeliefert. Der Dateikopf entscheidet über das Format. Eingaben sind reiner Text und werden beim Ausliefern maskiert.

Ein Bild gilt für Englisch und Französisch zugleich (eine Zeile mit `lang = 'all'`). Der Alternativtext ist ebenfalls einer für beide Sprachen.

Übersetzung: Ändert der Owner nur eine Sprache eines Textes, übersetzt das Modell sie nach dem Speichern in die andere (`lib/site-translate.ts`, dasselbe `DEEPSEEK_API_KEY` wie beim Blog, siehe `docs/SOCIAL.md`). Ändert er beide, gelten seine Worte. Fehlt der Schlüssel oder schlägt der Aufruf fehl, wird nur die geänderte Sprache gespeichert, die andere bleibt wie sie war, und die Seite sagt das. Die Übersetzung steht als normale Zeile in `site_content` und lässt sich danach von Hand ändern. Im `audit_log` steht `(auto-translated)`. Titel und Beschreibung der Seite sind nur Englisch und werden nicht übersetzt.

Nicht editierbar: Impressum, Datenschutz, Menü- und Fußzeilenlinks ohne Text. Kontaktdaten stehen weiter nur in den HTML-Dateien. Ändert der Owner sie unter `/site`, ist das seine Entscheidung und steht im `audit_log` (`site_text`, `site_image`, `site_reset`).

## Migrationen

`scripts/migrate.mjs` führt `migrations/*.sql` der Reihe nach aus und merkt sich in `schema_migrations` nur den Dateinamen, ohne Prüfsumme. Eine schon eingetragene Datei läuft nie wieder, auch wenn sich der Text ändert. Deshalb bleiben die historischen Nummern `0001` bis `0020` stehen. Die Wissens-Inserts aus `0013`, `0014`, `0019` und `0020` sind aus den gemeinsamen Dateien in `tenants/<id>/seeds/` gewandert. Auf einer Datenbank, die diese Nummern schon angewendet hat, bleiben die alten Zeilen liegen; der Seed fügt nur ein, was nach Titel und Sprache noch fehlt (`where not exists`). Eine neue Datenbank bekommt das Schema aus den Migrationen und die Texte nur aus dem Seed des gewählten Mandanten.

Danach schreibt `tenant_seeds` den Namen `<id>/<datei>`. Eine geänderte Seed-Datei läuft nicht erneut. Neue Inhalte sind eine neue Datei mit derselben `where not exists`-Bedingung.

`npm run build` migriert nur, wenn `DATABASE_URL` gesetzt ist und `VERCEL_ENV` leer oder `production` ist. Preview und `development` auf Vercel überspringen die Datenbank. `MIGRATE_ON_BUILD=1` hebt das nur außerhalb von Production bewusst auf. Lokal ohne `VERCEL_ENV` bleibt das bisherige Verhalten: Migration, sobald `DATABASE_URL` da ist.

`DATABASE_URL` darf einen Query `sslmode=require` haben, zum Beispiel wenn die Datenbank über TLS auf Port 443 oder 54323 erreichbar ist. App, Migration und `scripts/create-user.mjs` geben das an den Treiber `postgres` weiter. `require` schaltet TLS ein und lässt die Zertifikatsprüfung aus, wie libpq. Das Lesen der URL, inklusive Port, wirft nicht. `verify-full` und `verify-ca` prüfen das Zertifikat. Ohne `sslmode` bleibt die Verbindung ohne TLS-Zwang. Kein Zertifikat und kein Passwort liegen im Repo.

## Cron

`vercel.json` enthält keinen Zeitplan. Entscheidung: keine Vercel-Crons und kein Vercel Pro. Der Versand, der Health-Check, der Blog-Job und der Social-Job werden von cron auf dem Contabo-Server aufgerufen. Anleitung und Beispiel: `docs/CRON-CONTABO.md`, `ops/contabo/crontab.example`. Am Server wird nichts eingerichtet, solange Firmin das nicht freigibt. Social-Schalter und Variablennamen: `docs/SOCIAL.md`.

`/api/jobs/deliver`, `/api/jobs/blog`, `/api/jobs/social` (GET und POST) und `/api/health` (GET) sind von außen erreichbar. Alle verlangen `Authorization: Bearer` mit `CRON_SECRET` aus der Umgebung dieses Mandanten. Der Vergleich hasht beide Seiten und ist zeitkonstant. Fehlt die Variable, antworten die Jobs mit 503 und senden nichts. Ein falscher Header ergibt 401.

Der Health-Check nennt nur Zähler zum Versandstau, keine Personendaten. Öffentlich ist er trotzdem nicht: jeder Aufruf liest die Datenbank. Dieselbe Absicherung wie beim Versand verhindert das. Die Ruhezeit 00:30–07:00 CET gilt nur für den Versand, weil der Nachrichten an Endkunden schickt. Der Health-Check sendet keine Nachricht und hat diese Pause nicht.

## Tests

`npm test` prüft Rollen, STOP-Parsing, Elision, die Ablehnung einer fehlenden `TENANT_ID` und dass die Namen aus `config.json` außerhalb von `tenants/` nicht im Kern vorkommen. `npm run test:db` braucht eine lokale Postgres (`localhost`). Der Isolationstest legt `portal_iso_a` und `portal_iso_b` an, migriert sie mit zwei verschiedenen `TENANT_ID`, prüft dass eine erfundene Zeile und die Firmentexte nicht hinüberreichen, und löscht die Datenbanken wieder. Fremde Hosts werden nicht angefasst.

## Offen gegenüber der Spezifikation

Vorhanden und mit Tests belegt: Klick, getrennte nicht vorausgewählte Häkchen, Einwilligung, Nummernbestätigung, ein Tracking-Code pro Nummer und Kampagne, OTP-Ablauf und Fehlversuche, STOP / STOP ALLE / STOP ALL / STOP TOUT ohne Rücksicht auf Großschreibung und Leerzeichen, Wirkung auf wartende Nachrichten, manuelles STOP über `/codes` für E-Mail oder einen anderen Kanal, Append-only-Zeilen in `consent_events` und `media_consents`.

Nicht gebaut, deshalb blockiert und kein Livegang:

- Nachweisspeicher im Sinn des Leitfadens „Elektronische Bestätigung“: Wortlaut, Version, Auswahl, Person, Zeitpunkt, Kanal und Ereignis-ID als zugriffsbeschränkter, änderungssicherer Speicher mit Löschfrist. Heute liegen Einwilligungen in `consent_events` (Telefon, Art, Kanal, Textversion, Kampagne, Nachrichten-ID) und Foto/Name in `media_consents`. Es fehlt die Löschfrist, ein gesonderter Zugriff und der vollständige Nachweisumfang.
- Eingehende E-Mail wird nicht gelesen. STOP per E-Mail wirkt nur, wenn ihn jemand unter `/codes` einträgt.
- Messenger bestätigt die Nummer nicht beim Anbieter. Telegram verlangt die eigene Kontaktkarte. Der WhatsApp-Pfad ist im Code, die Oberfläche führt über Telegram oder Messenger.
- Kein Magic-Link-WhatsApp, kein Mobile Money, keine Zahlungs-Webhooks. Es wird kein Code ergänzt, der Geld für Dritte hält.
- Kein Secret-Manager im Repo. Geheimnisse bleiben Umgebungsvariablen des jeweiligen Projekts.
- Eigener Datenbankbenutzer, Backups, Wiederherstellung und Vertragsende sind Betrieb, nicht dieser Code. Die Dossiers unter `tenants/<id>/docs/` führen sie als offen.
