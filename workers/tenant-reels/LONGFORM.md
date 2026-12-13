# Langformat-Pilot ADTEC (Säulen-Videos 8–15 Min.)

Entscheidung Firmin, 13.12.2026: Langformat-Pilot mit NDASI wöchentlich und
ADTEC zweiwöchentlich, Premiere sonntags 19:00 Uhr. Konzept-Grundlage:
Recherche-Bericht `research_notes/social-video-longform-konzept-20261213-1352`
(§§ B, D, E3, F). Dieses Dokument beschreibt Format, Produktionsweg, Fahrplan
und Messlatte für ADTEC. Umsetzung im Code: `tenant_reels/longform.py`
(render-only, veröffentlicht nie), CLI `longform-check` / `longform-render`.

## Format

- **Säule:** 8–15 Min., 16:9 (1920×1080), Kapitelstruktur mit eingeblendeten
  Kapitelkarten und YouTube-Kapiteln in der Beschreibung.
- **Kanäle:** YouTube (Premiere, geplant) + Facebook (Page-Video-Upload).
  Facebook ist für Kamerun + Diaspora der stärkste Kanal und kennt seit Juni
  2025 kein Längenlimit. Instagram/TikTok bekommen nur die Shorts (≤ 3 Min.).
- **Sprachen:** EN + FR, FR als **eigene Vertonung** (gleiche Entscheidung wie
  NDASI), nicht als Untertitel-Ersatz. Beide Sprachversionen entstehen aus
  derselben Szenen-Timeline (eine Episoden-Definition je Sprache).
- **Zweite Tonspur (Annahme, nicht verifiziert):** Die YouTube-Upload-API
  nimmt pro Video nur eine Tonspur; Mehrsprachen-Audio ist eine
  Studio-Funktion. Der NDASI-Pilot klärt die API-Frage parallel. Verfahren hier
  ist kompatibel zu beiden Ausgängen: EN-Master mit Premiere hochladen, FR
  entweder im Studio als zweite Tonspur anhängen oder als FR-Zwilling
  hochladen. Der Render-Weg ist in beiden Fällen identisch.
- **Inhalts-Regeln (Recherche §F):** Kein Logo-Intro, keine Begrüßung; Hook und
  Ergebnis-Versprechen in den ersten Sekunden, erster echter Wert bis
  ~Sekunde 20, jedes Kapitel öffnet eine neue Frage. Ziel-Haltequote:
  ≥ 60 % der Zuschauer bei Sekunde 30.
- **KI-Hinweis:** Wie bei den Reels eingebrannt (erste/letzte 3 s) und per OCR
  geprüft (16:9-LABEL_GUARD), `is_ai_generated` / `containsSyntheticMedia`
  immer gesetzt, Stimmen-Nachweis (CC BY-SA für Piper upmc) in der
  Beschreibung.

## Produktionsweg — ohne Kamera-Team

Eine Säule entsteht vollständig aus vorhandenem Material:

1. **Skript aus der Portal-Wissensbasis** (56 Einträge EN/FR, `knowledge`):
   Kosten-, Genehmigungs-, Ablauf- und FAQ-Einträge liefern die belegten
   Aussagen. Was die Wissensbasis nicht hergibt (konkrete Baupreis-Spannen je
   Stufe), wird im Skript als `[[FIGURES_PENDING: …]]` markiert — die
   Produktions-Validierung **verweigert den Render**, solange ein Marker
   offen ist. Keine erfundenen Zahlen.
2. **Bilder:** Pexels-Stock-Video (quer) + Stock-Fotos, dazu die lokalen
   Mandanten-Assets (Portal-/Blog-Fotos, frühere Reel-Medien) über
   `TR_ASSET_DIRS`. Pro Kapitel mindestens 2, Ziel 3 Szenen. FLUX bleibt im
   Langformat standardmäßig aus (Kosten; Reel-Regel „max. 1 KI-Bild“ gilt
   nicht für Säulen, weil Stock + echte Fotos reichen).
3. **Stimmen:** Die lizenzierten Tenant-Stimmen des Reel-Bestands
   (Worker-CHANGELOG 0.2.0): EN Kokoro `am_michael` (Apache 2.0), FR Piper
   `fr_FR-upmc-medium`, Sprecher `pierre` (CC BY-SA 4.0). Lange Texte werden
   satzweise in Chunks synthetisiert (`synthesize_long`); schlägt ein Chunk
   fehl, fällt die Episode — kein stummer Musik-Ersatz. Autor ist die Marke
   („ADTEC Construction“), nie eine Person.
4. **Musik:** owona-music-Bett wie bei den Reels, unter der Sprache geduckt
   (12 dB), bei Bedarf auf Episodenlänge geloopt.
5. **Render:** 16:9-Slideshow aus Szenen-Segmenten (langsamer Zoom statt
   Standbild-Starre, keine Überblendungen), Hook, Kapitelkarten, Endkarte mit
   Beratungs-CTA. Guards: Größe 1920×1080, Ton vorhanden, Dauer im
   8–15-Min.-Fenster, Label-Beweis. Ergebnis: `rendered` + `publish_plan.json`
   + `description.txt`. **Veröffentlicht wird nichts.**

## Episode 1 (konkret)

**„What Does It Really Cost to Build a House in Buea? Stage by Stage“** /
FR: **„Combien coûte vraiment la construction d’une maison à Buea ? Étape par
étape“** — das Kosten-Gespräch beantwortet die Diaspora-Frage Nr. 1 und kommt
ohne einen Meter neues Filmmaterial aus. Skripte:
`fixtures/longform/adtec_ep01_costs_en.json` / `_fr.json`, 8 Kapitel
(Frage → 5 Preisfaktoren → Genehmigung mit den Gebühren aus der Wissensbasis
inkl. deren Vorbehalt „2021, beim Council bestätigen“ → Fundament → Mauern/
Dach/Finishing → Zeit & Meilenstein-Zahlung → Bauen aus dem Ausland →
nächster Schritt). Geschätzte Dauer (TTS-Zeichen/Minute, `longform-check`):
EN ≈ 8,1 Min., FR ≈ 9,7 Min. — maßgeblich ist die echte Sprachdauer im
Render (DURATION_GUARD prüft das 8–15-Min.-Fenster am fertigen Video).

**Offener Punkt vor Produktion:** Die zwei `FIGURES_PENDING`-Marker
(Preis-Spannen Fundament/Struktur und Mauern/Dach/Finishing) muss ADTEC
(Etuge) mit echten Zahlen füllen oder die Passagen werden ohne Zahlen
gesprochen. Erst dann läuft `longform-check --production` grün.

## Veröffentlichungs-Weg — eigene Schiene, bewusst nicht die Portal-Queue

Die bekannte Publishing-Lücke der Tenant-Reels betrifft Langformat erst
recht: Die Portal-Claim-Logik (`selectClaim`) gibt Zeilen im Status
`rendered` nie wieder aus — ein vorgerendertes Video wird nie gepostet (in
der Queue hat bisher kein ADTEC-Reel `published` erreicht). Eine Säule, die
denselben Weg nähme, würde als `rendered` enden und nie erscheinen.

**Die Säule nimmt deshalb einen eigenen Weg** (im `publish_plan` als Daten
vorbereitet, Ausführung ist ein eigener, freizugebender Schritt):

- **YouTube:** Upload als „privat mit Termin“ (`publishAt` = Premiere
  So 19:00), danach automatisch öffentlich. Nicht der Shorts-Pfad
  (`post_youtube.py` hängt `#shorts` an und ist auf Kurzform ausgelegt).
- **Facebook:** Page-Video-Upload (kein Längenlimit), **nicht** die
  Reels-/Scheduler-API (dort 3–90 s Deckel — Recherche §A3).
- Der generelle Publish-Fix für die Reel-Queue (Publish-only-Durchlauf für
  `rendered`-Zeilen oder Admin-Aktion „Veröffentlichen“) ist eine **separate
  Entscheidung von Firmin** und wird hier nicht mitgebaut; die Säule hängt
  nicht davon ab.

## Fahrplan (Europe/Berlin = WAT im Winter, 0 h Versatz)

| Was | Wann |
|---|---|
| Produktion Episode (Render, beide Sprachen) | Samstag 14:30–16:30, in der Premieren-Woche |
| Upload + Premiere-Termin setzen | Samstag nach dem Render (privat, `publishAt`) |
| **Premiere YouTube + Facebook** | **Sonntag 19:00**, zweiwöchentlich |
| Shorts aus der Säule (über die bestehende Reel-Pipeline) | 3×/Woche in den zwei Wochen nach der Premiere (Di/Do/Sa-Fenster der Reel-Slots 10:30/18:00) |

Premieren: **So 27.12.2026**, dann 10.01., 24.01., 07.02.2027 … (zweiwöchentlich).
Das Produktionsfenster kollidiert mit keinem Blog-/Reel-Slot (Sa 14:30 läuft
nur der leichte Cover-Timer) und mit keinem Musik-Belegungsfenster des
owona-music-Dienstes (06:50–07:40, 07:50–08:25, 18:50–19:30, 19:50–20:25).
Der Render läuft unter derselben globalen Tenant-Reels-Sperre wie die Reels,
damit nie zwei Mandanten-Jobs gleichzeitig rendern. Timer/Unit für das
Produktionsfenster ist ein Deploy-Schritt (eigenes Go), nicht Teil dieses PR.

**Shorts-Ableitung:** Aus jeder Säule werden 3 Shorts pro Woche geschnitten —
redaktionell über die bestehende Portal-Reel-Pipeline (Skript aus den
Kapitel-Kernpunkten, CTA auf die Säule). Kein neuer Code; die Shorts sind der
Finder, die Säule ist das Vertrauens-Stück (Recherche §E3-Trichter:
Fortschritts-Clip → Kosten-Gespräch → Fallstudie → WhatsApp-Beratung).

## Messlatte (Bewertung nach 28–90 Tagen, nie nach 48 h)

- **Hauptziel: qualifizierte Anfragen** — WhatsApp-/Beratungs-Anfragen, die
  auf die Säule verweisen (Zählung über den Portal-Kontaktweg; vor Premiere 1
  als Prozess mit Etuge festlegen).
- **Wiedergabezeit:** Watchtime-Stunden und durchschnittliche Wiedergabedauer
  je Episode; Haltequote bei Sekunde 30 (Ziel ≥ 60 %).
- **Trichter-Wirkung:** Shorts-Aufrufe → Säulen-Aufrufe → Anfragen.
- Nach 3 Episoden (Ende Februar 2027) Bilanz: weiter zweiwöchentlich,
  wöchentlich oder Format anpassen. Aufrufe allein sind **kein** Erfolg —
  ein 12-Min.-Kosten-Gespräch, das 200 Diaspora-Zuschauer zur Hälfte sehen,
  schlägt einen 100k-Short ohne Buea-Bezug (Recherche §E3).

## Offene Go-Punkte (nichts davon ist mit diesem PR erledigt)

1. Merge dieses PR (Firmin-Go je PR wie immer).
2. Etuge füllt/bestätigt die `FIGURES_PENDING`-Zahlen für Episode 1.
3. Deploy des Worker-Codes + optionale systemd-Unit fürs Produktionsfenster.
4. Publish-Ausführung für Premiere 1 (YouTube-Termin + Facebook-Upload) —
   eigener Schritt nach dem ersten erfolgreichen Render.
5. Publish-Fix der Reel-Queue: separate Entscheidung (läuft bereits).

## Risiken / Annahmen (ehrlich)

- **Annahme zweite Tonspur:** s. o. — NDASI-Pilot klärt parallel; Verfahren
  ist zu beiden Ausgängen kompatibel.
- **TTS-Langform-Qualität:** 8–10 Min. Piper/Kokoro am Stück sind monotoner
  als ein Reel; Kapitel-Pausen (0,7 s) und Musikbett helfen, ersetzen aber
  keine echte Moderation. Nach Episode 1 anhören und ehrlich bewerten.
- **Musikbett-Länge:** owona-music generiert Reel-Längen; für 10 Min. wird
  das Bett geloopt (hörbarer Übergang möglich). Alternative (ruhigeres,
  längeres Bett) ist eine spätere Verbesserung, kein Pilot-Blocker.
- **Stock-Passgenauigkeit:** Pexels-Baustellen sind selten kamerunische
  Baustellen; lokale Mandanten-Assets haben Vorrang, wo vorhanden. Echte
  Baustellen-Fotos von Etuge verbessern jede weitere Episode.
- **Genehmigungs-Zahlen** in Episode 1 stammen aus der Wissensbasis und
  tragen deren Vorbehalt (Studie 2021, unverifiziert) auch im Skript —
  redaktionell so gewollt, ⚖️ vor Premiere ggf. gegenprüfen.
