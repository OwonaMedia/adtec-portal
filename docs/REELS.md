# Reels

Kurze Hochformat-Videos. Dieses Repo speichert die Zeilen, prüft die Texte und stellt die Worker-API. Rendern und Veröffentlichen passiert nicht auf Vercel. Ein Python- und ffmpeg-Worker auf dem Contabo-Server holt sich eine Zeile, baut das Video und meldet das Ergebnis. Diesen Worker baut ein anderer Lauf. Hier wird kein ffmpeg installiert und kein Server angefasst.

Die Werte der Variablen stehen nur in der Umgebung. Dieses Dokument nennt nur Namen.

## Schalter

`REELS_ENABLED` ist standardmäßig aus. Nur `1`, `true`, `on` oder `yes` legt nach einem veröffentlichten Blogartikel Reel-Zeilen an und lässt den Worker eine Zeile abholen. Die Datei `tenants/<id>/reels.json` muss zusätzlich `enabled` auf wahr haben. Fehlt eines von beiden, bleibt die Schnittstelle stumm und beansprucht nichts.

`REELS_TEST_MODE` ist standardmäßig an. Solange die Variable fehlt oder nicht ausdrücklich `0`, `false`, `off` oder `no` ist, darf der Worker rendern, aber nicht veröffentlichen. Meldet er trotzdem `published`, speichert das Portal die https-Datei als `rendered`, verwirft die Plattform-IDs und setzt keinen Veröffentlichungszeitpunkt.

Dieselbe Variable `CRON_SECRET` wie bei `/api/jobs/deliver` schützt die Schnittstelle. Fehlt sie, ist die Antwort 503 und der Körper `unavailable`. Ein falscher Header ist 401 und der Körper `unauthorized`.

## Stimme

`voice_mode` ist `clone_salomon` nur, wenn der Autor genau `Salomon Owona` ist und die Sprache `en` ist. Jede französische Zeile und jeder andere Autor, auch der Geschäftsführer aus dem Impressum, ist `generic_tts`. Es gibt keinen Klon von Etuge Lovert und keinen von Ronald Akwo Ghong. Die Datenbank lehnt einen verbotenen Klon ab. Die französische Konfiguration hat keinen Klon-Hinweis.

Der gesprochene Satz kommt aus dem Artikeltitel und dem Auszug, plus dem Markenschluss aus `reels.json`, höchstens 160 Zeichen. Der Hinweis im Text ist Pflicht. Der Eigentümer hat den Wortlaut am 2026-12-03 freigegeben (`aiNoticeReview`: `approved 2026-12-03`). Der Wortlaut selbst bleibt: auf Englisch der Klon-Hinweis nur für Salomon Owona, sonst eine generierte Stimme, in beiden Sprachen der Hinweis auf KI-Bilder. Die Stimmenregel bleibt: `clone_salomon` nur für Salomon Owona auf Englisch, sonst `generic_tts`.

## Tor

Instagram und TikTok enthalten `Link in bio` beziehungsweise `Lien en bio` und keine URL. Facebook und YouTube enthalten den kurzen https-Link auf den Artikel. Höchstens fünf Hashtags. YouTube enthält `#shorts`. Preise, Heilversprechen und die gesperrten Wörter aus `social.json` bleiben verboten. Ein Verstoß speichert die Zeile als `rejected`. Der Worker bekommt sie nicht.

Plattformen in `reels.json`: Facebook, Instagram, YouTube und TikTok an. LinkedIn und Pinterest aus. Sendezeiten in `Europe/Berlin`: ADTEC 10:30 und 18:00, NHY 11:30 und 21:00. Länge 30 bis 45 Sekunden, fünf Szenen, höchstens ein KI-Standbild. Das KI-Standbild übernimmt `imageContext` aus `social.json`. Der Rest kommt aus den Stock-Suchen zum Bauen. Abstand 11 Stunden. Ein veröffentlichter Blogartikel legt eine Reel-Zeile an, wenn `REELS_ENABLED` an ist und `reels.json` `enabled` wahr ist. Die Blogseite zeigt die https-Videodatei, sobald der Worker sie gemeldet hat. YouTube- und TikTok-Beiträge, die noch in der Warteschlange liegen, übernehmen dieselbe Datei.

## API

`GET /api/reels/next`

Beansprucht eine fällige Zeile mit Status `planned`. Ein zweiter Aufruf in der Laufzeit liefert dieselbe Zeile und verlängert die Ausleihe um 30 Minuten. Eine abgelaufene Ausleihe wird erneut beansprucht, auch innerhalb der 11 Stunden. Ein neues Reel wartet den Abstand ab. Antwort 200:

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
    "branding": {
      "wordmark": "",
      "cta": "",
      "siteUrl": "https://example.test",
      "colors": { "accent": "#000000", "accentInk": "#ffffff", "themeLight": "#000000", "themeDark": "#000000" }
    }
  }
}
```

`mode` ist `disabled`, `test` oder `live`. Ohne fällige Zeile ist `reel` null. `disabled` beansprucht nichts. Die Farben, das Wortmarken-Wort, der Aufruf und die Site-URL kommen aus der Mandantenkonfiguration und aus `reels.json`. Keine Token in dieser Antwort.

`POST /api/reels/:id/result`

```json
{
  "videoUrl": "https://example.test/reel.mp4",
  "coverUrl": "https://example.test/reel.jpg",
  "durationSeconds": 36,
  "status": "rendered",
  "externalIds": { "youtube": "abc123" },
  "error": ""
}
```

`videoUrl` und `coverUrl` sind öffentliche https-Adressen ohne Benutzername. `durationSeconds` ist eine ganze Zahl von 1 bis 180. `status` ist `rendered`, `published` oder `failed`. `externalIds` gilt nur im Live-Modus und nur für Facebook, Instagram, YouTube und TikTok. `error` wird gekürzt und von Geheimnissen befreit, bevor es in der Zeile landet.

Erlaubte Übergänge von `claimed`, `rendered`, `gated` oder `failed`. `published` bleibt `published`. `rejected`, `blocked` und `planned` lehnen das Ergebnis mit 409 ab. Eine unbekannte Zeile ist 404. Ein kaputter Körper ist 400.

## Stände

`planned` wartet auf den Slot. `claimed` ist die Ausleihe. `rendered` hat eine Videodatei. `gated` heißt, eine Datei liegt vor und das Tor ist beim erneuten Prüfen durch. `published` nur im Live-Modus mit Plattform-IDs. `failed` ist ein Worker-Fehler. `rejected` ist das Tor. `blocked` setzt der Eigentümer. Blockieren und erneutes Prüfen stehen im Reiter unter `/content`.

## Was der Eigentümer noch setzt

Der Hinweiswortlaut ist freigegeben. Die Schalter in der Umgebung bleiben, wie der Code sie vorgibt: `REELS_ENABLED` aus, `REELS_TEST_MODE` an. Produktion je Mandant braucht `REELS_ENABLED=1` und `REELS_TEST_MODE=0`. Dieses Repo ändert diese Vorgaben nicht. Der Contabo-Worker wird nicht von diesem Repo installiert. Kein Crontab-Eintrag für das Rendern: der Worker ruft die API selbst mit `CRON_SECRET`. Die Timer stehen unter `workers/tenant-reels/systemd/slots/`.
