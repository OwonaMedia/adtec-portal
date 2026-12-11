# Neuen Mandanten anlegen

Ein neuer Mandant ist ein neuer Ordner unter `tenants/` plus eigene Daten –
kein neuer Code und keine Teständerung. Die Test-Suite leitet ihre
Erwartungen aus den Dateien des Mandanten selbst ab; wer die Schritte hier
befolgt, ist ohne weitere Anpassung grün.

## 1. Mandanten-Ordner aus der Demo kopieren

`tenants/demo/` ist die Vorlage. Kopieren nach `tenants/<id>/` (klein,
`a-z`, Ziffern, `-`) und befüllen:

- `config.json` – Name, Rechtsname (`legalName`), Domain, Farben, Module,
  `bot.telegramUsername` (gültiger Bot-Name, kein Token), Texte EN/FR.
  Keine E-Mail-Adressen und keine Telefonnummern in Config oder Seeds.
- `social.json` – Loader-Regeln (`lib/social-config.ts`): mindestens 2
  Autoren mit eindeutigen Namen, `postingSlots` nicht leer,
  `aiNoticeReview`/`authorNote` tragen bis zur echten Freigabe die Marker
  `TODO_OWNER_REVIEW` / `TODO_OWNER_CONFIRM` (nie ein `approved`/`confirmed`
  vortäuschen). Zweiter Autor ist der Geschäftsführer; derselbe Name muss im
  Impressum stehen (s. u.). Solange der Mandant nicht aktiv postet:
  `enabledPlatforms: []` und Handles als Platzhalter (`TODO_…` oder
  `…DISABLED`) – die Suite prüft inaktive Mandanten genau darauf.
- `reels.json` – bis zur Freigabe `enabled: false`.
- `public/` – alle Dateien der Liste `GENERATED_PUBLIC`
  (`scripts/prepare-tenant.mjs`). Die Startseite braucht die volle
  Chrome-Struktur wie die Demo: Kopfzeile mit `id="main-nav"`,
  `class="menu-toggle"`, Sprach-`div.language`, Logo
  (`assets/images/logo.jpg`) und `data-fr`-Texten; Fußzeile mit dem
  Rechtsnamen aus der `config.json`. Jede der sechs Seiten
  (`index, services, portfolio, faq, about, contact`) braucht mindestens
  einen Text-Platz (`data-fr`), ein Bild und Titel/Meta-Beschreibung.
- `public/impressum.html` – mit der Zeile
  `Managing director / Gérant: <Name>` (derselbe Name wie Autor 2 in der
  `social.json`) und dem Blog-Verantwortlichen (Herausgeber).
- `seeds/` – Start-Inhalte der Wissensbasis; französische Texte ohne
  falsche Elision.

## 2. Datenbank und App-User

Auf dem Server (tenant-pg) nach dem Muster von ADTEC/NHY: eigene Datenbank
`<id>`, eigene Login-Rolle `<id>_app` (kein Superuser, Owner nur der eigenen
Datenbank), `pg_hba.conf`-Zeile `hostssl` + `scram-sha-256` nur für diese
Rolle auf diese Datenbank, Passwort nur in `/srv/tenant-pg/secrets/<id>_app`
(0600). Negativtest: Die neue Rolle darf die Datenbanken der anderen
Mandanten nicht erreichen.

## 3. Backup aufnehmen

`<id>` in die Mandantenliste von `/usr/local/sbin/tenant-pg-backup.sh`
aufnehmen (eigenes Verzeichnis `/root/backups/tenant-pg/<id>/`), einmal von
Hand laufen lassen und einen Restore-Test in eine Scratch-Datenbank machen
(Tabellenzahl prüfen, Scratch wieder löschen).

## 4. Coolify-Projekt und App

Eigenes Coolify-Projekt je Kunde (Mandantentrennung). App aus diesem Repo,
Branch `main`, Build Pack Nixpacks, Port 3000, Node-Version pinnen.
Env-Satz wie bei den bestehenden Mandanten, davon fest:
`TENANT_ID=<id>` und `MIGRATE_ON_BUILD=0` (Migration nie im Build).
Zugangswerte nur über den sicheren Weg übertragen, nie in Chat oder Logs.

## 5. Release-Schritt und Smoke

Vor dem ersten Deploy: `TENANT_ID=<id> npm run release:migrate` (prüft den
frischen Dump, migriert, legt die Seeds an). Danach Deploy und Smoke-Test:
Startseite, `/login`, `/blog` antworten, Test-Login funktioniert.

## 6. Ring-Zuordnung

Der neue Mandant startet immer als **Ring 2** (siehe
`docs/ops/release-prozess.md`) – nie als Canary. Erst wenn er stabil läuft,
kann Firmin die Ring-Reihenfolge ändern.

## 7. Vertrag und Nachweise

Vor dem ersten echten Datenverkehr: AVV-Paket mit dem Kunden klären,
Anlage 3 (Unterauftragnehmer) um den Mandanten ergänzen und den
Nachweise-Ordner `/root/_ops/mandanten/<id>/` anlegen (Bestätigungen und
Exporte je Kunde getrennt).
