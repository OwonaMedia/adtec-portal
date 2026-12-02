# Projektkarte ADTEC (Entwurf)

**Hinweis:** Die versionierte Vorlage „Projektkarte“ liegt nicht vor (vom Nutzer bestätigt: keine weiteren Dokumente). Dies ist ein Entwurf nach der im Tenant-Builder-Prompt beschriebenen Struktur. Keine Quelle wurde bisher aus einer Primärquelle geprüft. Alles Ungeprüfte ist „ungeklärt“. „Erfüllt“ nur mit Nachweis.

**Livegang-Entscheidung: Blockiert – kein Livegang. Blockiert – keine Echtdaten.** Es gibt keine Freigabe (Platzhalter [Name/Rolle], [Kanal] sind nicht ausgefüllt).

## 1. Steckbrief
| Feld | Wert |
|---|---|
| Mandanten-ID | tenant-elcon-[Jahr] (Platzhalter) |
| Kunde | ADTEC (einziger Mandant dieses Systems) |
| Domain | adtec.ndasi.com (DNS nicht geändert, Freigabe fehlt) |
| Betreiber/Marketer | [Name, Rolle: Platzhalter] |
| Ansprechpartner ADTEC | [Platzhalter] |
| Vertragsstatus | [Platzhalter]; Provision/Rabatt/Audit-Recht noch nicht festgelegt |
| Komponenten | LP-Website, Kunden-Login-Dashboard, Codesystem, Chat-Kanäle Telegram + Facebook Messenger (WhatsApp später), regelbasierter Chat-Assistent, Monats-CSV |
| Umgebung | nur lokale Testumgebung, erfundene Daten |
| Hosting/DB | [Vercel-Projekt, Postgres: nicht angelegt, Freigabe fehlt] |

## 2. Anforderungen
Spalten: Art | Geltung | Quelle (Link, Prüfdatum) | Verantwortlich / Fachprüfung | Nachweis | Status | Blocker | nächste Prüfung

### Sicherheit
| Anforderung | Art | Geltung | Quelle | Verantw. | Nachweis | Status | Blocker |
|---|---|---|---|---|---|---|---|
| Mandantentrennung (eigene DB/Projekt/Secrets) | Vertrag/Norm | ja | – | [ ] | Test fehlt; nur ein Mandant, kein Cross-Tenant-Test gelaufen | offen | ja |
| Secrets im Secret-Manager | Empfehlung | ja | – | [ ] | keine Secrets im Code; Manager nicht eingerichtet | offen | ja |
| Passwörter gehasht, Sessions, Rate-Limits | Empfehlung | ja | – | [ ] | Code vorhanden (scrypt, Limits); keine externe Prüfung | in Arbeit | ja (Fachprüfung) |
| Webhook-Prüfung (Telegram Secret-Token, Messenger HMAC) | Plattformregel | ja | Anbieterdoku nicht geprüft (Meta-Seite nicht erreichbar) | [ ] | Smoke-Test lokal mit Attrappe: falsche Signatur 401/403, Doppelmeldung einmal | in Arbeit | ja (echte Anbieter-Tests fehlen) |
| Legitimation im Chat (Kundennummer + Einmalcode, Sperren) | Empfehlung | ja | – | [ ] | 5 DB-Tests grün (Testdaten) | in Arbeit | ja (Fachprüfung) |
| Append-only Nachweise (Einlösung, Storno, Einwilligung, Audit) | Empfehlung | ja | – | [ ] | DB-Test „Nachweis-Tabellen sind nur anhängend“ | in Arbeit | ja (Nachweisspeicher gemäß Leitfaden fehlt) |

### Datenschutz und Gesetze (alle ungeklärt)
| Anforderung | Art | Geltung | Quelle | Status | Blocker |
|---|---|---|---|---|---|
| DSGVO (Betreiber in Deutschland) | Gesetz | ungeklärt | [nicht recherchiert] | offen | ja |
| Kamerun Gesetz Nr. 2024/017 (Übergangsfrist laut Prompt-Stand am 23.06.2026 beendet, offene Pflichten = überfällig/dringend) | Gesetz | ungeklärt | [nicht recherchiert; nur Sekundärquellen laut Prompt] | offen | ja |
| Rollen je Verarbeitung (Kunde Verantwortlicher / Betreiber Auftragsverarbeiter); eigene Zwecke (Provisionsabrechnung des Marketers) zur rechtlichen Prüfung | Gesetz | ungeklärt | – | offen | ja |
| Übermittlungsprüfung beide Richtungen (DE ⇄ Kamerun) + Genehmigung/Grundlage | Gesetz | ungeklärt | – | offen | ja – „Blockiert – keine Echtdaten“ |
| Weitere Empfänger: Telegram, Meta (Messenger), Hoster, Datenbank-Anbieter | Gesetz/Vertrag | ungeklärt | – | offen | ja |
| Datenschutzbehörde, ANTIC-Rolle, Registrierung, DSB, EU-Vertreter, Finanzdaten-Regeln | Gesetz | ungeklärt | – | offen | ja |
| Datenpannen: sofortige Meldewege (Behörde/Betroffene), Eskalation an Betreiber | Gesetz | ungeklärt | – | offen | ja |
| Einwilligung je Zweck, nicht vorausgewählt, Wortlaut versioniert (`draft-0.3`, nicht geprüft) | Gesetz | ungeklärt | – | in Arbeit | ja |
| Datenschutzerklärung (`public/privacy.html` ist Platzhalter) | Gesetz | ja (Informationspflicht, Umfang ungeklärt) | – | offen | ja |
| Löschfristen, Export-/Löschauftrag | Gesetz | ungeklärt | – | offen | ja |

### Plattformen (Messaging)
| Anforderung | Art | Geltung | Quelle | Status | Blocker |
|---|---|---|---|---|---|
| Telegram: Bot über @BotFather, Webhook mit `secret_token`, Nutzer muss Bot starten | Plattformregel | ja | [Telegram Bot API Doku: Abruf nicht erfolgt] | offen | ja |
| Messenger: Facebook-Seite, Meta-App, ggf. App-Review/Berechtigungen | Plattformregel | ungeklärt | [Meta-Doku nicht erreichbar] | offen | ja |
| Messenger: 24-Stunden-Fenster; Tags laut Sekundärquellen (conferbot.com 20.08.2026, monochat.ai 08.10.2026; abgerufen 29.11.2026) ab 27.04.2026 teils abgeschafft; Werbung außerhalb des Fensters nur über Meta-Marketing-Nachrichten mit Opt-in | Plattformregel | ungeklärt (Sekundärquellen, nicht gegengeprüft) | s. links | offen | ja |
| Messenger-Telefonnummer-Schnellantwort: Eigentum der Nummer vom Anbieter nicht bestätigt | Plattformregel/Produkt | ungeklärt | – | offen | ja |
| WhatsApp (spätere Option): Konto, Vorlagen, Inhaber schriftlich | Plattformregel | später | – | nicht zutreffend (jetzt) | nein (bis zur Aktivierung) |
| Vercel/Hosting-Bedingungen, Kosten | Vertrag | ungeklärt | – | offen | ja |

### Produkt, SaaS/Branche, Marketing, Lokales
| Anforderung | Art | Geltung | Status | Blocker |
|---|---|---|---|---|
| Kundenbereich `/my` + Chat: Projektstatus, Angebote/Rechnungen/Zahlungsstatus, Termine, Dokumente, Ansprechpartner, Rabattcode (Umfang vom Nutzer gewählt; Test 24 DB-Tests inkl. Kunden-Isolation) | Produkt | ja | in Arbeit (Testdaten) | ja (Fachprüfung, Datenschutz Rechnungsdaten ungeklärt) |
| Wissensbasis des Chat-Bots (Inhalte liefert ADTEC; sonst keine Antworten) | Produkt | ja | offen | ja |
| Rückmeldung von Mitarbeitern an den Chat (fehlt) | Produkt | ja | offen | nein |
| Werbe-Opt-in als eigener Zweck (derzeit ein Chat-Einwilligungs-Haken) | Marketing/Gesetz | ungeklärt | offen | ja |
| Lokale Sprachen/Kanäle (EN/FR vorhanden) | Lokales | ja | in Arbeit | nein |
| Mobile Money (CamPay/ElyonPay), Händlerkonto im Namen des Kunden; Anbindung an `/api/redeem` | Plattform/Vertrag | ungeklärt | offen | ja |

### Rechte und Verträge
| Anforderung | Art | Status | Blocker |
|---|---|---|---|
| Provisionsvereinbarung (Satz, Rabatt, Audit-Recht, Streitweg, Vertragsstrafen) – Testwerte nur Platzhalter | Vertrag | offen | ja |
| Rechte an Vorlage/Technik zwischen Betreiber und Kunde | Vertrag | offen | ja |
| AVV mit Anlagen 1–3 und Unterauftragsverarbeitern (Telegram/Meta/Hoster nur nach Prüfung eintragen, nichts erfinden) | Vertrag | offen | ja |
| Lizenz/Herkunft der übernommenen LP- und Limbewood-Inhalte, Bilder (Unsplash) | Recht | ungeklärt | ja |
| Impressum (Footer verweist noch auf owona.de) | Gesetz | offen | ja |

### Betrieb
| Anforderung | Nachweis | Status |
|---|---|---|
| Backups mit getesteter Wiederherstellung | keiner | offen |
| Rollback nach Fehl-Update | keiner | offen |
| Idempotente Zahlungs-Webhooks | `/api/redeem` idempotent per `order_ref` (DB-Test); Zahlungs-Webhook nicht gebaut | in Arbeit |
| Überwachung, Protokolle, Kostenlimits | keiner | offen |
| Versand-Job für wartende Nachrichten (derzeit nur direkt nach Kontakt-Freigabe) | – | offen |
| Ende des Kundenverhältnisses (Export, Löschung, Schlüsselsperre) | keiner | offen |

## 3. Dokumente je Kunde (Status nach Compliance-Prompt)
| Dokument | Version | Status | Bestätigungsweg | Nachweisverweis | Offene Punkte | Blockiert? |
|---|---|---|---|---|---|---|
| 01 AVV + Anlagen 1–3 | – (Vorlage fehlt) | nicht erstellt | [Portal/Signatur, Vertretungsbefugnis, Anwalt] | – | Vorlage, Angaben ADTEC, Unterauftragsverarbeiter | Blockiert – keine Echtdaten |
| 02 Datenschutzerklärung | – (Platzhalter) | nicht erstellt | bereitstellen, keine Einwilligung | – | Vorlage, Angaben | Blockiert |
| 03 Einwilligung | `draft-0.3` (Entwurf im Code, ungeprüft) | erstellt (Entwurf) | Web-Haken + Chat-Start | – | Prüfung, je Zweck getrennt | Blockiert |
| 04 Export-/Löschauftrag | – | nicht erstellt | – | – | Vorlage | Blockiert |
| 05 Datenpannen-Meldung | – | nicht erstellt | – | – | Meldewege klären | Blockiert |
| 06 Leitfaden elektronische Bestätigung | – | nicht erstellt | – | – | Vorlage | Blockiert |

## 4. Qualitätssicherung (Nachweise)
| Test | Stand |
|---|---|
| Cross-Tenant | nicht durchgeführt (kein zweiter Mandant); Livegang ohne Test nicht erlaubt |
| Codesystem | 24 DB-Tests + 15 Logik-Tests grün (Testumgebung, erfundene Daten); Ablauf nach Kanalwechsel Telegram/Messenger |
| Telegram/Messenger-Flow | lokaler Smoke-Test mit Attrappe (`MESSAGING_MOCK=1`); echter Bot/Seite nicht getestet |
| WhatsApp | nicht zutreffend (später) |
| Mobile Money | nicht durchgeführt |
| Bericht | CSV-Test (Storno) vorhanden; Prüfung durch Fachperson fehlt |
| Datenschutz (Einwilligungen dokumentiert, Magic-Link) | teilweise; Nachweisspeicher nach Leitfaden fehlt |
| STOP in Kanälen | DB-Test grün (Telegram/Messenger/Web/E-Mail); Test mit echtem Kanal fehlt |

## 5. Änderungshistorie
| Datum | Änderung |
|---|---|
| [Datum] | Entwurf angelegt; WhatsApp durch Telegram ersetzt, Messenger ergänzt, Chat-Assistent gebaut (Testumgebung) |

## 6. Nächste Schritte
1. Vorlagen (Projektkarte, 6 Dokumente, Anwaltsprüfliste) bereitstellen oder Erstellung freigeben.
2. Aktuelle Primärquellen recherchieren (Telegram, Meta, DSGVO, Gesetz Nr. 2024/017) mit Link und Abrufdatum.
3. Freigaben mit Name/Rolle/Kanal festlegen (Vercel, DB, DNS, Bot/Seite).
4. Anwaltliche Prüfung von Einwilligung, Chat-Bot-Datenfluss und Provisionsmodell.
