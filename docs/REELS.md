# Reels

Kurze Hochformat-Videos. Dieses Repo speichert die Zeilen, prüft die Texte und stellt die Worker-API. Rendern und Veröffentlichen passiert nicht auf Vercel. Ein Python- und ffmpeg-Worker auf dem Contabo-Server holt sich eine Zeile, baut das Video und meldet das Ergebnis. Diesen Worker baut ein anderer Lauf. Hier wird kein ffmpeg installiert und kein Server angefasst.

Die Werte der Variablen stehen nur in der Umgebung. Dieses Dokument nennt nur Namen.

## Schalter

`REELS_ENABLED` ist standardmäßig aus. Nur `1`, `true`, `on` oder `yes` legt nach einem veröffentlichten Blogartikel Reel-Zeilen an und lässt den Worker eine Zeile abholen. Die Datei `tenants/<id>/reels.json` muss zusätzlich `enabled` auf wahr haben. Fehlt eines von beiden, bleibt die Schnittstelle stumm und beansprucht nichts.

`REELS_TEST_MODE` ist standardmäßig an. Solange die Variable fehlt oder nicht ausdrücklich `0`, `false`, `off` oder `no` ist, darf der Worker rendern, aber nicht veröffentlichen. Meldet er trotzdem `published`, speichert das Portal die https-Datei als `rendered`, verwirft die Plattform-IDs und setzt keinen Veröffentlichungszeitpunkt.

Dieselbe Variable `CRON_SECRET` wie bei `/api/jobs/deliver` schützt die Schnittstelle. Fehlt sie, ist die Antwort 503 und der Körper `unavailable`. Ein falscher Header ist 401 und der Körper `unauthorized`.

## Stimme

Es gibt keinen Stimmklon mehr. `voice_mode` ist immer `generic_tts`, für jeden Autor und jede Sprache. Der alte Modus `clone_salomon` ist am 11.12.2026 entfernt: Der Worker hat den Klon nie gesprochen – er hat NDASIs `synthesize_voice` aufgerufen, das nur generische KI-Stimmen spricht –, aber Caption und eingebrannter Hinweis haben trotzdem „Voice clone of Salomon Owona" behauptet (Beleg: ADTEC-Reel 11.12.2026, Tonspur Kokoro `af_heart`, Label „clone"). Alte Zeilen mit `voice_mode` `clone_salomon` lehnt der Worker beim Abholen ab, statt sie mit falschem Label zu rendern. Die Datenbank lässt `clone_salomon` weiterhin nur für Salomon Owona auf Englisch zu (Migration 0022); neue Zeilen bekommen den Wert nicht mehr.

Die Stimmen sind der NDASI-Stand (männlich): Englisch Kokoro `am_michael` (Apache 2.0), Französisch Piper `fr_FR-upmc-medium`, Sprecher `pierre` (CC BY-SA 4.0, Namensnennung nötig). Der Worker wählt die Stimme aus der tatsächlich laufenden Engine – Englisch Kokoro zuerst, Französisch Piper zuerst – und hängt den genauen Nachweis (Stimme + Lizenz) zur Laufzeit an die Captions an, wenn die Stimme wirklich gesprochen hat. Der Hinweis im Portaltext nennt nur die generische KI-Stimme und ist damit immer wahr, egal welche Engine gesprochen hat.

Der gesprochene Satz kommt aus dem Artikeltitel und dem Auszug, plus dem Markenschluss aus `reels.json`, höchstens 160 Zeichen. Der Hinweis im Text ist Pflicht. Der Eigentümer hat den Wortlaut am 2026-12-03 freigegeben (`aiNoticeReview`: `approved 2026-12-03`). Der Wortlaut selbst bleibt: in beiden Sprachen eine generierte Stimme, dazu der Hinweis auf KI-Bilder.

## Tor

Instagram und TikTok enthalten `Link in bio` beziehungsweise `Lien en bio` und keine URL. Facebook und YouTube enthalten den kurzen https-Link auf den Artikel. Höchstens fünf Hashtags. YouTube enthält `#shorts`. Preise, Heilversprechen und die gesperrten Wörter aus `social.json` bleiben verboten. Ein Verstoß speichert die Zeile als `rejected`. Der Worker bekommt sie nicht.

Plattformen in `reels.json`: Facebook, Instagram, YouTube und TikTok an. LinkedIn und Pinterest aus. Sendezeiten in `Europe/Berlin`: ADTEC 10:30 und 18:00, NHY 11:30 und 21:00. Länge 30 bis 45 Sekunden, fünf Szenen, höchstens ein KI-Standbild. Das KI-Standbild übernimmt `imageContext` aus `social.json`. Der Rest kommt aus den Stock-Suchen zum Bauen. Abstand (`cooldownHours`): Der gespeicherte Wert ist eine Obergrenze; wirksam wird der kleinere Wert aus Obergrenze und kleinstem Slot-Abstand minus 30 Minuten – ADTEC effektiv 7 Stunden (Slots 7,5 Stunden auseinander), NHY effektiv 9 Stunden (Slots 9,5 Stunden auseinander). Vorher fraß der Abstand von 11 Stunden den zweiten Tages-Slot. Lassen die Slots keinen positiven Abstand zu, lehnt der Konfigurations-Lader die Datei ab. Ein veröffentlichter Blogartikel legt eine Reel-Zeile an, wenn `REELS_ENABLED` an ist und `reels.json` `enabled` wahr ist. Die Blogseite zeigt die https-Videodatei, sobald der Worker sie gemeldet hat. YouTube- und TikTok-Beiträge, die noch in der Warteschlange liegen, übernehmen dieselbe Datei.

## API

`GET /api/reels/next`

Beansprucht eine fällige Zeile mit Status `planned`. Ein zweiter Aufruf in der Laufzeit liefert dieselbe Zeile und verlängert die Ausleihe um 30 Minuten. Eine abgelaufene Ausleihe wird erneut beansprucht, auch innerhalb des Abstands. Ein neues Reel wartet den Abstand ab.

Steht kein Plan an und ist der Abstand seit der letzten Aktivität verstrichen, beansprucht dieselbe Schnittstelle stattdessen eine Zeile mit Status `rendered` und vorhandener Videodatei für einen reinen Veröffentlichungs-Durchlauf: Die Antwort trägt dann `publishOnly: true` und zusätzlich `videoUrl`, `coverUrl`, `durationSeconds` und `externalIds`. Der Worker lädt die gespeicherte Datei herunter und veröffentlicht sie, ohne neu zu rendern. Plattformen, die schon eine externe ID haben, überspringt er – nichts wird doppelt gepostet. Ein fälliger Plan geht dem Durchlauf immer vor, und der Abstand gilt auch für ihn. Antwort 200:

```json
{
  "ok": true,
  "mode": "test",
  "reel": {
    "id": "uuid",
    "lang": "en",
    "voiceMode": "generic_tts",
    "script": "gesprochener Satz",
    "scenes": { "durationMin": 30, "durationMax": 45, "maxAiStills": 1, "scenes": [] },
    "captions": { "facebook": "", "instagram": "", "youtube": "", "tiktok": "" },
    "authorName": "",
    "blogPath": "/blog/slug?lang=en",
    "leaseUntil": "2026-01-01T00:30:00.000Z",
    "claimedAt": "2026-01-01T00:00:00.000Z",
    "publishOnly": false,
    "branding": {
      "wordmark": "",
      "cta": "",
      "siteUrl": "https://example.test",
      "colors": { "accent": "#000000", "accentInk": "#ffffff", "themeLight": "#000000", "themeDark": "#000000" }
    }
  }
}
```

Bei `publishOnly: true` kommen `videoUrl`, `coverUrl`, `durationSeconds` und `externalIds` dazu; `script` und `scenes` sind für den Durchlauf ohne Belang.

`mode` ist `disabled`, `test` oder `live`. Ohne fällige Zeile ist `reel` null. `disabled` beansprucht nichts. Die Farben, das Wortmarken-Wort, der Aufruf und die Site-URL kommen aus der Mandantenkonfiguration und aus `reels.json`. Keine Token in dieser Antwort.

`POST /api/reels/:id/result`

```json
{
  "videoUrl": "https://example.test/reel.mp4",
  "coverUrl": "https://example.test/reel.jpg",
  "durationSeconds": 36,
  "status": "rendered",
  "externalIds": { "youtube": "abc123" },
  "error": "",
  "claimedAt": "2026-01-01T00:00:00.000Z"
}
```

`videoUrl` und `coverUrl` sind öffentliche https-Adressen ohne Benutzername. `durationSeconds` ist eine ganze Zahl von 1 bis 180. `status` ist `rendered`, `published` oder `failed`. `externalIds` gilt nur im Live-Modus und nur für Facebook, Instagram, YouTube und TikTok. `error` wird gekürzt und von Geheimnissen befreit, bevor es in der Zeile landet.

Erlaubte Übergänge von `claimed`, `rendered`, `gated` oder `failed`. `published` bleibt `published`. `rejected`, `blocked` und `planned` lehnen das Ergebnis mit 409 ab. Eine unbekannte Zeile ist 404. Ein kaputter Körper ist 400.

Lease und Claim-Epoche: Die Lease (30 Minuten) steuert nur, ab wann eine liegen gebliebene Zeile erneut beansprucht werden darf. Der Worker schickt im Ergebnis die `claimedAt` seines Claims mit (Claim-Epoche). Ist sie unverändert, nimmt das Portal das Ergebnis auch nach Lease-Ablauf an – ein langer Render unter Last stirbt nicht mehr an der Lease. Hat ein neuer Claim die Zeile übernommen (`claimedAt` gewechselt), lehnt das Portal die alte Meldung mit 409 (`stale_claim`) ab; der alte Worker führt seinen Lauf dann lokal als Lease-Verlust. Ohne `claimedAt` (alter Worker) gilt das bisherige Verhalten ohne Epochen-Prüfung.

## Stände

`planned` wartet auf den Slot. `claimed` ist die Ausleihe. `rendered` hat eine Videodatei; eine solche Zeile kann die Schnittstelle nach dem Abstand erneut beanspruchen – nur zum Veröffentlichen, nicht zum Rendern (siehe API). Liefert der Veröffentlichungs-Durchlauf keine neue Plattform-ID, bleibt die Zeile `rendered` und wird beim nächsten freien Slot erneut versucht; ein harter Fehler (zum Beispiel eine nicht ladbare Datei) setzt sie auf `failed`, von wo der Eigentümer sie wie bisher erneut prüfen kann. `gated` heißt, eine Datei liegt vor und das Tor ist beim erneuten Prüfen durch. `published` nur im Live-Modus mit Plattform-IDs. `failed` ist ein Worker-Fehler. `rejected` ist das Tor. `blocked` setzt der Eigentümer. Blockieren und erneutes Prüfen stehen im Reiter unter `/content`.

## Was der Eigentümer noch setzt

Der Hinweiswortlaut ist freigegeben. Die Schalter in der Umgebung bleiben, wie der Code sie vorgibt: `REELS_ENABLED` aus, `REELS_TEST_MODE` an. Produktion je Mandant braucht `REELS_ENABLED=1` und `REELS_TEST_MODE=0`. Dieses Repo ändert diese Vorgaben nicht. Der Contabo-Worker wird nicht von diesem Repo installiert. Kein Crontab-Eintrag für das Rendern: der Worker ruft die API selbst mit `CRON_SECRET`. Die Timer stehen unter `workers/tenant-reels/systemd/slots/`.

