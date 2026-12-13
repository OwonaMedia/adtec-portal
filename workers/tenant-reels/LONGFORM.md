# Langformat (Säulen-Videos 8–15 Min.) — generisches Format

Der tenant-reels-Worker kann neben den 30–45-s-Reels auch **Säulen-Videos**
rendern: 16:9, 8–15 Min., Kapitelstruktur. Umsetzung: `tenant_reels/longform.py`,
CLI `longform-check` / `longform-render`. Der konkrete Pilot-Plan (Themen,
Fahrplan, Messlatte) liegt beim jeweiligen Mandanten im Mandanten-Verzeichnis
(`tenants/<id>/docs/LONGFORM_PILOT.md`, Episoden unter `tenants/<id>/longform/`).

## Format

- **Säule:** 8–15 Min., 1920×1080, Kapitel mit eingeblendeten Kapitelkarten
  und YouTube-Kapiteliste in der Beschreibung.
- **Kanäle:** YouTube (Premiere, geplant) + Facebook (Page-Video-Upload, kein
  Längenlimit). Instagram/TikTok bekommen nur Shorts (≤ 3 Min.) aus der Säule.
- **Sprachen:** EN + FR, FR als **eigene Vertonung**, nicht als
  Untertitel-Ersatz. Beide Sprachversionen entstehen aus derselben
  Szenen-Timeline (eine Episoden-Definition je Sprache).
- **Zweite Tonspur (Annahme, nicht verifiziert):** Die YouTube-Upload-API
  nimmt pro Video nur eine Tonspur; Mehrsprachen-Audio ist eine
  Studio-Funktion und wird an anderer Stelle geklärt. Das Verfahren hier ist
  zu beiden Ausgängen kompatibel (EN-Master hochladen; FR als zweite Tonspur
  im Studio oder als FR-Zwilling) — der Render-Weg ist identisch.
- **Inhalts-Regeln:** Kein Logo-Intro, keine Begrüßung; Hook und Versprechen
  in den ersten Sekunden, erster echter Wert bis ~Sekunde 20, jedes Kapitel
  öffnet eine neue Frage. Ziel-Haltequote ≥ 60 % bei Sekunde 30.
- **KI-Hinweis:** Eingebrannt (erste/letzte 3 s) und per OCR geprüft
  (16:9-LABEL_GUARD), `is_ai_generated` / `containsSyntheticMedia` immer
  gesetzt, Stimmen-Nachweis in der Beschreibung.

## Produktionsweg — ohne Kamera-Team

1. **Skript aus der Portal-Wissensbasis** des Mandanten (belegte Aussagen).
   Was die Wissensbasis nicht hergibt, wird im Skript als
   `[[FIGURES_PENDING: …]]` markiert — die Produktions-Validierung
   **verweigert den Render**, solange ein Marker offen ist. Keine erfundenen
   Zahlen.
2. **Bilder:** Pexels-Stock-Video (quer) + Stock-Fotos, dazu die lokalen
   Mandanten-Assets (`TR_ASSET_DIRS`: Portal-/Blog-Fotos, frühere
   Reel-Medien). Pro Kapitel mindestens 2, Ziel 3 Szenen. FLUX bleibt im
   Langformat standardmäßig aus (Kosten).
3. **Stimmen:** Die lizenzierten Tenant-Stimmen des Reel-Bestands
   (Worker-CHANGELOG 0.2.0): EN Kokoro `am_michael` (Apache 2.0), FR Piper
   `fr_FR-upmc-medium`, Sprecher `pierre` (CC BY-SA 4.0). Lange Texte werden
   satzweise in Chunks synthetisiert (`synthesize_long`); schlägt ein Chunk
   fehl, fällt die Episode — kein stummer Musik-Ersatz. Autor ist immer die
   Marke, nie eine Person.
4. **Musik:** owona-music-Bett wie bei den Reels, unter der Sprache geduckt
   (12 dB), bei Bedarf auf Episodenlänge geloopt.
5. **Render:** Szenen-Segmente (langsamer Zoom, keine Überblendungen), Hook,
   Kapitelkarten, Endkarte mit CTA. Guards: 1920×1080, Ton vorhanden, Dauer
   im 8–15-Min.-Fenster, Label-Beweis. Ergebnis: `rendered` +
   `publish_plan.json` + `description.txt`. **Veröffentlicht wird nichts.**

## Veröffentlichungs-Weg — eigene Schiene, bewusst nicht die Portal-Queue

Die Portal-Claim-Logik (`selectClaim`) gibt Zeilen im Status `rendered` nie
wieder aus — ein vorgerendertes Video wird nie gepostet. Eine Säule, die
denselben Weg nähme, würde als `rendered` enden und nie erscheinen. Die Säule
nimmt deshalb einen eigenen Weg (im `publish_plan` als Daten vorbereitet;
Ausführung ist ein eigener, freizugebender Schritt):

- **YouTube:** Upload als „privat mit Termin“ (`publishAt` = Premiere),
  danach automatisch öffentlich. Nicht der Shorts-Pfad (`post_youtube.py`
  hängt `#shorts` an).
- **Facebook:** Page-Video-Upload (kein Längenlimit), **nicht** die
  Reels-/Scheduler-API (dort 3–90 s Deckel).
- Ein genereller Publish-Fix für die Reel-Queue ist eine separate
  Entscheidung und wird hier nicht mitgebaut; die Säule hängt nicht davon ab.

## Shorts-Ableitung

Aus jeder Säule werden Shorts über die bestehende Portal-Reel-Pipeline
geschnitten (Skript aus den Kapitel-Kernpunkten, CTA auf die Säule). Kein
neuer Code: Die Shorts sind der Finder, die Säule ist das Vertrauens-Stück.
