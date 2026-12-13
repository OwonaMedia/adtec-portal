# Langformat-Pilot ADTEC — Plan, Fahrplan, Messlatte

Entscheidung Firmin, 13.12.2026: Langformat-Pilot mit NDASI wöchentlich und
ADTEC zweiwöchentlich, Premiere sonntags 19:00 Uhr; FR als eigene Vertonung.
Konzept-Grundlage: Recherche-Bericht
`research_notes/social-video-longform-konzept-20261213-1352` (§§ B, D, E3, F).
Das generische Format und der Produktionsweg stehen in
`workers/tenant-reels/LONGFORM.md`; dieses Dokument ist der ADTEC-spezifische
Pilot-Plan. Ziel der Säule: **qualifizierte Anfragen (WhatsApp-Beratung)**,
nicht Aufrufe — ADTEC verkauft eine Hausbau-Entscheidung, und dafür zählt
Vertrauen (Bautagebuch, Kosten-Gespräch, Fallstudie), nicht Reichweite.

## Episode 1 (konkret)

**„What Does It Really Cost to Build a House in Buea? Stage by Stage“** /
FR: **„Combien coûte vraiment la construction d’une maison à Buea ? Étape par
étape“** — das Kosten-Gespräch beantwortet die Diaspora-Frage Nr. 1 und kommt
ohne einen Meter neues Filmmaterial aus. Skripte:
`tenants/adtec/longform/adtec_ep01_costs_en.json` / `_fr.json`, 8 Kapitel
(Frage → 5 Preisfaktoren → Genehmigung mit den Gebühren aus der Wissensbasis
inkl. deren Vorbehalt „2021, beim Council bestätigen“ → Fundament → Mauern/
Dach/Finishing → Zeit & Meilenstein-Zahlung → Bauen aus dem Ausland →
nächster Schritt). Geschätzte Dauer (TTS-Zeichen/Minute, `longform-check`):
EN ≈ 8,1 Min., FR ≈ 9,7 Min. — maßgeblich ist die echte Sprachdauer im
Render (DURATION_GUARD prüft das 8–15-Min.-Fenster am fertigen Video).

**Offener Punkt vor Produktion:** Die zwei `FIGURES_PENDING`-Marker
(Preis-Spannen Fundament/Struktur und Mauern/Dach/Finishing) muss ADTEC
(Etuge) mit echten Zahlen füllen — die Wissensbasis (56 Einträge EN/FR)
enthält bewusst keine Baupreis-Spannen. Alternativ werden die Passagen ohne
Zahlen gesprochen. Erst dann läuft `longform-check --production` grün.

## Fahrplan (Europe/Berlin = WAT im Winter, 0 h Versatz)

| Was | Wann |
|---|---|
| Produktion Episode (Render, beide Sprachen) | Samstag 14:30–16:30, in der Premieren-Woche |
| Upload + Premiere-Termin setzen | Samstag nach dem Render (privat, `publishAt`) |
| **Premiere YouTube + Facebook** | **Sonntag 19:00**, zweiwöchentlich |
| Shorts aus der Säule (über die bestehende Reel-Pipeline) | 3×/Woche in den zwei Wochen nach der Premiere, in den Reel-Slots 10:30/18:00 |

Premieren: **So 27.12.2026**, dann 10.01., 24.01., 07.02.2027 …
(zweiwöchentlich). Das Produktionsfenster kollidiert mit keinem Blog-/
Reel-Slot (Sa 14:30 läuft nur der leichte Cover-Timer) und mit keinem
Musik-Belegungsfenster des owona-music-Dienstes (06:50–07:40, 07:50–08:25,
18:50–19:30, 19:50–20:25). Der Render läuft unter derselben globalen
Tenant-Reels-Sperre wie die Reels. Timer/Unit für das Produktionsfenster ist
ein Deploy-Schritt (eigenes Go), nicht Teil des Worker-PR.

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

## Offene Go-Punkte (nichts davon ist mit dem Worker-PR erledigt)

1. Merge des Worker-PR (Firmin-Go je PR wie immer).
2. Etuge füllt/bestätigt die `FIGURES_PENDING`-Zahlen für Episode 1.
3. Deploy des Worker-Codes + optionale systemd-Unit fürs Produktionsfenster.
4. Publish-Ausführung für Premiere 1 (YouTube-Termin + Facebook-Upload) —
   eigener Schritt nach dem ersten erfolgreichen Render.
5. Publish-Fix der Reel-Queue: separate Entscheidung (läuft bereits).

## Risiken / Annahmen (ehrlich)

- **Annahme zweite Tonspur:** Die YouTube-Upload-API nimmt nur eine
  Tonspur; Mehrsprachen-Audio ist eine Studio-Funktion. Der NDASI-Pilot
  klärt die API-Frage parallel; das Verfahren hier (EN-Master + FR aus
  derselben Timeline) ist zu beiden Ausgängen kompatibel.
- **TTS-Langform-Qualität:** 8–10 Min. Piper/Kokoro am Stück sind monotoner
  als ein Reel; Kapitel-Pausen (0,7 s) und Musikbett helfen, ersetzen aber
  keine echte Moderation. Nach Episode 1 anhören und ehrlich bewerten.
- **Musikbett-Länge:** owona-music generiert Reel-Längen; für ~10 Min. wird
  das Bett geloopt (Übergang ggf. hörbar). Ruhigeres, längeres Bett ist eine
  spätere Verbesserung, kein Pilot-Blocker.
- **Stock-Passgenauigkeit:** Pexels-Baustellen sind selten kamerunische
  Baustellen; lokale Mandanten-Assets (Baustellen-/Blog-Fotos) haben Vorrang,
  wo vorhanden. Echte Baustellen-Fotos von Etuge verbessern jede weitere
  Episode (Bautagebuch-Futter für spätere Säulen).
- **Genehmigungs-Zahlen** in Episode 1 stammen aus der Wissensbasis und
  tragen deren Vorbehalt (Studie 2021, unverifiziert) auch im Skript —
  redaktionell so gewollt, ⚖️ vor Premiere ggf. gegenprüfen.
