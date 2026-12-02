# ADTEC (adtec.ndasi.com)

Zusammenführung von ADTEC Construction (Webseite, früher lpcon.owona.de) und Limbewood (Login-Dashboard, früher lw.owona.de) in einem Next.js-Projekt. `README.md` und `HANDOFF.md` stammen noch von Limbewood.

- **Öffentlich:** LP-Seiten liegen statisch in `public/` (`/` wird auf `index.html` umgeschrieben). Indexierbar, eigene Header (`next.config.mjs`). Jede Seite hat den Button „Client login“ → `/login`.
- **Geschützt:** Dashboard, Aufgaben, Genehmigungen, Budget, Risiken, Bautagebuch, Dokumente, Nachrichten, Team, Dateien. Middleware verlangt Session-Cookie, Seiten prüfen die Session in der DB. `noindex`, `no-store`, kein Referrer.
- **Entfernt gegenüber Limbewood:** alle Startdaten und Texte des privaten Limbe-Projekts (Migrationen 0002/0006 leer, Übersichtskarten, Guide). Branding: ADTEC.
- **Blog-Werkzeuge:** `lp-tools/` (Generator aus LP). Sie schreiben noch HTML ins Wurzelverzeichnis; Zielordner auf `public/` umstellen, bevor sie genutzt werden.

## Codesystem (Testmodus, nichts wird gesendet)
- **Ablauf:** `/c/<slug>` (Landingpage, zwei nicht vorausgewählte Haken, Wahl **Telegram** oder **Facebook Messenger**) → Start-Link in den Chat (Token 30 Min., einmalig, nur als Hash gespeichert) → Nummer teilen (Telegram: Kontakt-Freigabe, nur die eigene Nummer zählt; Messenger: Schnellantwort „Telefonnummer“, vom Anbieter nicht gesondert bestätigt, **ungeklärt**) → ein Tracking-Code pro Nummer und Kampagne, nur im Chat zugestellt. WhatsApp bleibt als spätere Option (alter OTP-Ablauf `/c/<slug>/verify`, `/api/whatsapp`, nicht verlinkt).
- **Einlösung lokal:** Rolle „ADTEC staff“ oder Besitzer im Dashboard unter `/codes`. **Online:** `POST /api/redeem` mit `Authorization: Bearer $REDEEM_API_KEY`, JSON `code`, `order_ref`, `order_value_xaf`; idempotent über `order_ref`.
- **Gegenkontrolle:** Jede Einlösung erzeugt eine Nachricht an den Endkunden (Text enthält noch `[CONTACT_PLACEHOLDER]`). Die Rolle „Marketer“ sieht Codes, Einlösungen, Stornos und Provision, aber keine Telefonnummern und kann nichts ändern.
- **Manipulationsschutz:** Einlösungen, Stornos, Einwilligungen und `code_audit` sind per DB-Trigger nur anhängend; Storno ist ein eigener Eintrag mit Grund. Provisionssatz wird je Einlösung festgehalten.
- **Bericht:** `/codes/report?month=YYYY-MM` (CSV). Satz `null` = „nicht festgelegt“, Betrag bleibt leer.
- **STOP:** `STOP` = Werbung, `STOP ALLE`/`STOP ALL`/`STOP TOUT` = alles, sofort, storniert wartende Nachrichten, wirkt auch über E-Mail/manuell (Formular unter `/codes`). Auch `/stop` (Telegram) = Werbung, `/stopall` = alles. Webhooks `/api/telegram` (Secret-Token-Header) und `/api/messenger` (HMAC-Signatur, Verify-Token) verarbeiten doppelte Ereignisse einmal; nach „STOP ALL“ antwortet der Bot nicht mehr.
- **Env (Secret-Manager, nie in Git):** `REDEEM_API_KEY`; Telegram: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`; Messenger: `MESSENGER_PAGE_TOKEN`, `MESSENGER_PAGE_USERNAME`, `MESSENGER_APP_SECRET`, `MESSENGER_VERIFY_TOKEN`, `MESSENGER_GRAPH_VERSION` (aktuelle Version aus der Anbieterdoku, kein Standardwert); später WhatsApp: `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`; Test: `MESSAGING_MOCK=1` (Versand gilt als gesendet, nichts geht raus), `TEST_SHOW_OUTBOX=1`. Zustellung wartender Nachrichten läuft derzeit nur direkt nach der Kontakt-Freigabe; ein Versand-Job für später fehlt.
- **Tests:** `npm test` (Logik) und `DATABASE_URL=… npm run test:db` (25 DB-Tests: Einwilligung, Telegram/Messenger-Start, fremder Kontakt, Limits, Einlösung, Storno, STOP, Append-only, Chat-Assistent).
- **Noch nicht gebaut (blockiert Livegang):** echter Versand über Telegram/Messenger (Bot bzw. Seite, Meta-App-Prüfung, 24-Stunden-Fenster bei Messenger später am Tag: Einlösebenachrichtigung kann scheitern; Stand der Meta-Regeln nicht aus Primärquelle geprüft, Seite war nicht erreichbar), Widerspruch des Endkunden zur Einlösung, Nachweisspeicher gemäß Leitfaden (Wortlaut-Version ist `draft-0.3`, nicht anwaltlich geprüft), Datenschutzerklärung (`public/privacy.html` ist Platzhalter), Löschfristen, Zahlungs-/Bestellanbindung für `/api/redeem`.

## Chat-Assistent (Telegram und Messenger, regelbasiert, ohne KI)
- **Produkte/Services/FAQ:** Antworten nur aus der gepflegten Wissensbasis (`/chat`, Bearbeiten nur Besitzer, EN/FR). Stichwort-Treffer; ohne Treffer fragt der Bot, ob die Frage an einen Mitarbeiter weitergegeben werden darf (erst nach JA gespeichert, Liste unter `/chat`). Es wird nichts erfunden.
- **Kundenanliegen:** Legitimation mit Kundennummer (`ADT-000000`, je Konto) **und** Einmalcode (8 Ziffern, 10 Min., einmalig, im eingeloggten Dashboard unter `/chat` erzeugt, nur als Hash gespeichert). Chat: `LINK ELC-000000 12345678`. Sitzung 30 Min. Inaktivität, `LOGOUT` beendet. Sperre: 5 Fehlversuche je Chat/15 Min., 10 je Kundennummer/Stunde, 5 je Code; Fehlermeldung immer gleich.
- **Umfang:** Team-Rollen: `STATUS`, `TASKS`, `DOCUMENTS` – nie mehr als das Dashboard derselben Rolle (`levelFor`). Kunden (Rolle `client`): `PROJECT` (Status, Fortschritt, Meilensteine), `INVOICES` (Angebote/Rechnungen/Zahlungsstatus), `APPOINTMENTS`, `DOCUMENTS` (Verträge, Pläne, Fotos als https-Links), `CONTACT`, `CODE` (eigener Rabattcode und Einlösestatus). Nichts davon ist per Chat änderbar.
- **Baugenehmigung Buea (Migration 0014):** Kundenrelevantes aus dem vom Nutzer gelieferten Text (Rechtsgrundlage, Unterlagen, Ablauf/Fristen, Gebühren als Referenz). **Nicht gegen amtliche Quellen geprüft** (kein Webzugang am 01.12.2026); die Quellen widersprechen sich bei Gebühren; die Antworten tragen den Vorbehalt. Nicht aufgenommen (für Endkunden nicht relevant): Steuern/MwSt 2026, Versicherungen, Arbeitsschutz, Marketing- und Vertragsempfehlungen. Offen: Wer die Genehmigung besorgt (Vertrag), der Bot verweist an Personal; Fachprüfung.
- **Baugenehmigung je Kunde (Migration 0015):** Personal pflegt unter `/my` je Kunde: Verantwortlicher (offen/ADTEC Construction/Kunde), Status, Einreichung, Quittung, Genehmigung, Unterlagen-Checkliste, Notiz. Kunde sieht es unter `/my` und per Chat `PERMIT`/`PERMIS`; die 45-Tage-Frist wird aus dem Einreichdatum berechnet, mit Vorbehalt (ungeprüfter Quelltext, keine Rechtsauskunft).
- **Wissensbasis:** Startinhalt (Migration 0013) aus dem Seitentext von ADTEC Construction (EN, FR als Übersetzung – bitte prüfen); Telefon/E-Mail fehlen (Platzhalter im Text) und sind nicht erfunden.
- **Offen:** Antwort-Zustellung von Mitarbeitern an den Chat fehlt (heute: Rückmeldung außerhalb des Chats); Datenschutz-Bewertung (Telegram/Meta als Dritte, Weitergabe der Fragen) **ungeklärt**.

## Kundenbereich `/my` (Rolle `client`)
- Kunden sehen **nur eigene** Daten (`user_id` = Sitzung; Parameter `?u=` wird für Kunden ignoriert). Team-Nachrichten, Team, Codes und Dateizugriff sind für `client` gesperrt (getestet: Redirect bzw. 404-Zugriff).
- ADTEC-Personal/Besitzer pflegt Daten unter `/my` (Projekt, Meilensteine, Angebote/Rechnungen mit **manuell gepflegtem** Zahlungsstatus, Termine, Dokument-Links, Telefonnummer des Kunden). Die Telefonnummer verknüpft den Rabattcode; nur Personal kann sie setzen.
- Kundennummer `ADT-000000` wird automatisch je Konto vergeben. Konten entstehen wie bisher per Einladung (Rolle „Client“).
- Offen: Rechnungen/Zahlungen kommen nicht automatisch aus Mobile Money; Fotos nur als Links (kein Upload für Kunden); Aufbewahrungsfristen und Datenschutz für Rechnungs-/Projektdaten **ungeklärt**; Zahlenformat im Chat ist fest en-US.

Lokal: `npm install`, `npx tsc --noEmit`, `npm test`; `npm run build` braucht `DATABASE_URL`.

## Offen vor Livegang (Stand: Test, nichts live)
- Eigenes Vercel-Projekt, eigene Postgres-DB, DNS `adtec.ndasi.com`: **Freigabe nötig**.
- Projektkarte, AVV/Datenschutzerklärung, Anwaltsprüfung, Übermittlungsprüfung: nicht erledigt, bis dahin „Blockiert – keine Echtdaten“.
- Dashboard-Module sind noch Bau-Projekt-Planung (Aufgaben, Budget, Genehmigungen); Zuschnitt für LP-Kunden klären.
- Mandantentrennung: ADTEC ist ein einzelner Mandant (eigene Datenbank/Projekt). Weitere Mandanten = eigene Kopie, nie gemeinsame Tabellen.
- Impressum-Link im Footer zeigt noch auf owona.de.

## Datenschutzerklärung und Einwilligung (Entwürfe)
Vorlagen vom Nutzer übernommen: `docs/vorlagen/02_Datenschutzerklaerung_DE.md`, `03_Einwilligung_DE.md`; EN-Entwurf unter `public/privacy.html` (verlinkt von der Landingpage). Alle Platzhalter `[ ]` bleiben sichtbar; nichts erfunden. Status: erstellt, **nicht geprüft/bereitgestellt/bestätigt**; Anwaltsprüfung, FR-Fassung, Textversion und Datum offen. Vorlage nennt WhatsApp, umgesetzt sind Telegram/Messenger: Anpassung durch Anwalt/Betreiber.

**Einwilligungen je Zweck (Migration 0017, Textversion `draft-0.3`):** A (Nachrichten zur Anfrage) und B (Werbung) sind getrennte, nicht vorausgewählte Haken auf der Landingpage; Werbung wird nur mit eigenem Opt-in (`opt_in_promo`) gesendet, `STOP` sperrt sie, ein neues A-Opt-in schaltet sie nicht wieder frei. C (Fotos) und D (Namensnennung) trägt das Personal je Kunde unter `/my` ein (Umfang, Kanäle, Dauer, **Nachweisverweis Pflicht**, anhängend, Widerruf als eigene Zeile). **E (Übermittlung ins Ausland) ist nicht gebaut:** wartet auf anwaltlich geprüften Text; eine Einwilligung ersetzt keine behördliche Genehmigung. Französische Datenschutzerklärung: `public/privacy-fr.html` (Entwurf, Übersetzung durch mich, nicht geprüft).

**Versand-Job und Antworten (Migration 0018):** `POST /api/jobs/deliver` (Header `Authorization: Bearer $CRON_SECRET`, ohne Secret immer 403) stellt wartende Telegram-/Messenger-Nachrichten und Personal-Antworten zu; Prüfung auf `STOP ALLE` direkt vor dem Senden, nie doppelt. Personal antwortet unter `/chat` auf weitergeleitete Fragen. Der Cron-Aufruf selbst ist **nicht eingerichtet** (Freigabe/Hosting nötig). Test: 28 DB-Tests.

**Blog:** `python3 lp-tools/scripts/build_blog.py` schreibt nach `public/` (getestet, Ergebnis identisch; `robots.txt` wird nicht mehr überschrieben, damit die Sperren der Portalrouten bleiben). **Fotos:** Anhänge liegen als `bytea` in der DB auf dem Contabo-Server, bis ADTEC sie löscht (`file-actions.ts`). Gelöschte Fotos bleiben in Backups bis zu deren Ablauf: Backup-Frist festlegen. Impressum: `public/impressum.html` ist ein Entwurf mit Platzhaltern (ADTEC-Angaben fehlen); owona.de hat mit ADTEC nichts zu tun und ist nicht mehr verlinkt.

**Selbst-Widerruf (Foto/Name):** Kunden widerrufen unter `/my` eigene Einwilligungen selbst (neuer Append-only-Eintrag, `evidence_ref = web-self-withdrawal`). Erteilen per Web ist bewusst **nicht** gebaut: es braucht einen anwaltlich geprüften Einwilligungstext. Foto-Upload durch Kunden ist ebenfalls nicht gebaut (Speicherort, Löschfristen, Prüfung offen).

**Impressum:** `public/impressum.html` (Geschäftsführer/Verantwortlicher Etuge Lovert, Blog Salomon Owona, Gmail und Telefon von der Seite); Anschrift, Rechtsform/RCCM und Blog-Zustelladresse fehlen noch. **Monitoring:** `GET /api/health` (Bearer `CRON_SECRET`) liefert Rückstau im Versand (503 bei Wartezeit > 15 Min.) ohne Personendaten; extern alle 5 Min. abfragen und bei 503 alarmieren (Einrichtung offen).

**Konto anlegen / Passwort ändern:** `DATABASE_URL=… USER_EMAIL=… USER_NAME=… [USER_ROLE=staff] node scripts/create-user.mjs` legt ein Konto an und gibt ein Einmal-Passwort aus (oder `USER_PASSWORD` setzen, min. 12 Zeichen). Angemeldete Nutzer ändern ihr Passwort unter `/account` (Link „Account“ im Kopf); danach werden alle anderen Sitzungen beendet.

**Rolle `director` (Geschäftsführung ADTEC, z. B. Etuge Lovert):** sieht alle Module einschließlich Codes, Einlösungen, Provisionssummen, Berichte und Kundendaten (`/my` mit Kundenauswahl), ändert aber nichts. So kann der Marketer seine Abrechnung nicht heimlich verändert bekommen. Anlegen: `USER_ROLE=director node scripts/create-user.mjs`. **Website:** `services.html` hat neue Karten für Gewerbebauten (Hotels u. a.), Projektentwicklung, Gehwege/Fundamente (keine Straßen); Migration `0019_knowledge_commercial.sql` ergänzt den Chat (24 Einträge). Referenzprojekte werden nicht behauptet.

**FAQ:** `public/faq.html` (16 Fragen, EN/FR, im Menü) und Migration `0020_knowledge_faq.sql` (Chat-Wissen, 56 Einträge). Text vom Betreiber geliefert, FR-Übersetzung von mir (ungeprüft). WhatsApp-Nummer, Büroadresse und RCCM fehlen noch.
