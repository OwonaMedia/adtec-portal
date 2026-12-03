# Architektur: ein Kern, ein Mandant je Projekt

Stand 2026-12-03. Dieses Dokument beschreibt das laufende System. Es ersetzt die ältere Limbewood-Beschreibung. Freigaben erteilt Firmin (Salomon Firmin Owona) in seinen Agenten-Chats. Hier stehen keine Geheimnisse und keine Rechtstexte.

## Kern und Mandant

Ein Repository. `TENANT_ID` wählt `tenants/<id>/`. Bekannte Kennungen sind `adtec` und `nhy`. Es gibt keine Mandantenspalte und keine gemeinsame Tabelle für Kundendaten.

Jeder Mandant hat ein eigenes Vercel-Projekt und eine eigene Postgres-Datenbank auf Contabo. `DATABASE_URL` darf `sslmode=require` tragen. Der Treiber öffnet dann TLS und behält den Port aus der URL. Schlüssel für Kanäle, Zahlung, Datenbank und Cron gehören immer nur zu diesem Mandanten. Gemeinsame Modellschlüssel (DeepSeek, Cloudflare) sind nur mit Freigabe des Eigentümers erlaubt.

## Kanäle

Jeder Mandant hat seinen eigenen Telegram-Bot. Messenger ist vorgesehen, WhatsApp ist optional. Der öffentliche Telegram-Nutzername steht in `config.json`. Token und Webhook-Geheimnisse stehen nur in der Umgebung des Projekts.

Webformular und STOP im Chat sind gebaut. Offen: ein vollständiger Nachweis-Speicher mit Aufbewahrungsfrist, STOP per E-Mail, WhatsApp in Produktion, Mobile Money.

## Blog, Social, Reels

Modul für Facebook, Instagram, YouTube, LinkedIn, TikTok und Pinterest. Sprachen Englisch und Französisch. Autoren wechseln zwischen Salomon Owona und dem Geschäftsführer des Mandanten. Der KI-Hinweis lautet `Written by AI, assisted by {author}` und `Rédigé par une IA, assisté par {author}`. `{author}` wird beim Speichern ersetzt. Das Tor ist fail-closed. Der Testmodus ist der Standard. Themen kommen aus der Website des Mandanten.

Artikel, Auszug und jede Bildunterschrift nennen den Firmennamen aus `legalName` als fertigen Satz. Fehlt er, oder steht im Französischen `d'` oder `qu'` vor einem Namen, der mit einem Konsonanten beginnt, wird der Entwurf einmal neu angefragt.

`imageContext` in `social.json` gilt für Cloudflare-Bildprompts von Blog, Social und der Reel-FLUX-Szene. Der Standard für ADTEC und NHY ist Kamerun und West- oder Zentralafrika: Menschen, Architektur, Materialien, Klima und passende Städte wie Yaoundé, Douala oder Limbe. Keine westliche Vorstadtsiedlung.

Blog-Uhrzeit `Europe/Berlin`: ADTEC 07:45, NHY 08:35. Reel-Uhrzeiten: ADTEC 10:30 und 18:00, NHY 11:30 und 21:00. Cron kommt vom Contabo-Server mit einem `CRON_SECRET` je Mandant. Keine Vercel-Crons.

Reels: Stimmklon nur für Salomon Owona auf Englisch. Sonst eine neutrale KI-Stimme mit KI-Hinweis. Ein veröffentlichter Blogartikel legt eine Reel-Zeile an, wenn `REELS_ENABLED` an ist. Die Blogseite zeigt das Video, sobald es gemeldet ist. YouTube und TikTok in der Social-Warteschlange übernehmen dieselbe Datei. Die Code-Vorgaben bleiben: `REELS_ENABLED` aus, `REELS_TEST_MODE` an. Produktion je Mandant setzt `REELS_ENABLED=1` und `REELS_TEST_MODE=0`.

Die Autorenliste ist am 2026-12-03 bestätigt. Der Reel-Hinweiswortlaut ist am selben Tag freigegeben und bleibt unverändert.

## Kundennummern

Neue Nummern nutzen `customerNoPrefix`. ADTEC bleibt `ADT`. NHY vergibt `NHY`. Schon vergebene Nummern bleiben gültig. Die Suche akzeptiert zusätzlich `legacyCustomerNoPrefixes`.

## Compliance

Isolation der Daten, Einwilligung, STOP, Testmodus und kein Livegang ohne Nachweis bleiben die Regeln. Die Vorlagen 01, 04, 05 und 06 fehlen. Sie werden hier nicht erfunden. Impressum bleibt vorerst unverändert. Die anwaltliche Prüfung ist verschoben.

Offen bleiben ausserdem: vollständiger Nachweis-Speicher mit Frist, STOP per E-Mail, WhatsApp in Produktion und Mobile Money.
