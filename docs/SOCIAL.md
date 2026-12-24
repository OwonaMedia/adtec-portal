# Blog und Social

Gemeinsames Modul für den öffentlichen Blog und für Beiträge auf Facebook, Instagram, YouTube, LinkedIn, TikTok und Pinterest. Die Texte entstehen aus einem Thema, durchlaufen ein Tor, das im Zweifel ablehnt, und gehen erst danach in den Versand. Es gibt keinen menschlichen Freigabeschritt. Eine Übersicht unter `/content` zeigt Entwürfe, die Warteschlange, veröffentlichte und abgelehnte Beiträge, die Gründe des Tors, und erlaubt Blockieren und erneutes Prüfen. Nur die Rolle Eigentümer ändert etwas. Kein Newsletter in diesem Modul.

Die Werte der Variablen stehen nur in der Umgebung des jeweiligen Mandantenprojekts. Dieses Dokument nennt nur Namen.

## Schalter

`SOCIAL_ENABLED` ist standardmäßig aus. Nur `1`, `true`, `on` oder `yes` erlaubt den Versand.

`SOCIAL_TEST_MODE` ist standardmäßig an. Solange die Variable fehlt oder nicht ausdrücklich `0`, `false`, `off` oder `no` ist, schreibt der Job nur eine Zeile `social dry-run platform=…` und ruft keine externe API auf. Das gilt auch für Pinterest.

Jede Plattform hat zusätzlich einen eigenen Schalter. Fehlt er, ist er nicht an, oder fehlt eine ihrer Pflichtvariablen, meldet der Adapter `not configured` und ruft nichts auf. Ist die Plattform vollständig, der globale Schalter aber aus, bleibt der Beitrag in der Warteschlange (`disabled`).

| Plattform | Schalter | Pflichtvariablen | Optional |
| --- | --- | --- | --- |
| Facebook | `SOCIAL_FACEBOOK_ENABLED` | `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN`, `META_GRAPH_VERSION`, `META_APP_ID`, `META_APP_SECRET` | |
| Instagram | `SOCIAL_INSTAGRAM_ENABLED` | `INSTAGRAM_BUSINESS_ACCOUNT_ID`, `INSTAGRAM_ACCESS_TOKEN`, `META_GRAPH_VERSION`, `META_APP_ID`, `META_APP_SECRET` | |
| YouTube | `SOCIAL_YOUTUBE_ENABLED` | `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN` | |
| LinkedIn | `SOCIAL_LINKEDIN_ENABLED` | `LINKEDIN_ORGANIZATION_ID`, `LINKEDIN_ACCESS_TOKEN` | |
| TikTok | `SOCIAL_TIKTOK_ENABLED` | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_ACCESS_TOKEN` | |
| Pinterest | `SOCIAL_PINTEREST_ENABLED` | `PINTEREST_ACCESS_TOKEN`, `PINTEREST_BOARD_ID` | `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET` |

`META_GRAPH_VERSION` hat die Form `v21.0`. Seiten- und Organisations-IDs sind Ziffern. `PINTEREST_BOARD_ID` ist die numerische Board-ID.

Texte und Bilder: `DEEPSEEK_API_KEY` (OpenAI-kompatible API, `https://api.deepseek.com/chat/completions`). Bilder: `CLOUDFLARE_ACCOUNT_ID` und `CLOUDFLARE_API_TOKEN` (Workers AI). Fehlt ein Schlüssel, tut der jeweilige Schritt nichts und der Job antwortet trotzdem mit 200.

Hashtag-Lookup (Blog-Lauf): `YOUTUBE_API_KEY` (YouTube Data API v3, nur lesend). Der Blog-Lauf ersetzt vor dem Einreihen der Social-Posts die Hashtag-Zeile jeder Caption durch ein themenpassendes Set aus dem Live-Lookup (Suchbegriffe aus Blog-Titel und Thema), Reihenfolge: frischer Cache (24 h, Datei `HASHTAG_CACHE_FILE`, Standard `.hashtag_cache.json` im Arbeitsverzeichnis) → Live-Lookup → unveränderte Caption. Quelle und Grund (`youtube`/`cache`/`static` + `reason`) stehen je Post in `social_posts.hashtag_meta` (Migration 0031) und als Zähler im Job-Ergebnis (`hashtags`). Ohne `YOUTUBE_API_KEY` bleibt jede Caption statisch und der Vermerk sagt ehrlich `no_provider`. Der Key gehört dem Mandanten (eigenes Google-Konto, Regel vom 14.12.2026) und wird vom Eigentümer serverseitig eingetragen, nie über Chat oder Repo.

## Plattformen einrichten

Die Handles und Board-IDs in `tenants/<id>/social.json` sind Platzhalter mit dem Vorsatz `TODO_`. Sie sind keine Geheimnisse und keine echten IDs.

- Facebook: Seiten-Token mit dem Recht, auf der Seite zu posten. Der Adapter sendet Text an `/{page-id}/feed` oder, mit Bild, an `/{page-id}/photos`.
- Instagram: Business-Konto, das mit der Seite verbunden ist. Ein Bild unter einer öffentlichen https-Adresse ist Pflicht. Der Adapter legt das Medium an und veröffentlicht es.
- LinkedIn: Organisationsseite. Der Adapter postet als `urn:li:organization:{id}`.
- YouTube: OAuth-Refresh. Der Adapter tauscht `YT_REFRESH_TOKEN` gegen ein kurzes Zugangs-Token und lädt eine https-Videodatei als öffentliches Video. Ein Bild reicht nicht.
- TikTok: Content Posting API, Video per `PULL_FROM_URL`, Sichtbarkeit `PUBLIC_TO_EVERYONE`. Nicht geprüfte Apps lehnen öffentliche Posts ab; der Beitrag wird dann `failed` und kann erneut versucht werden.
- Pinterest (Pinterest API v5): `POST https://api.pinterest.com/v5/pins`. Der Pin braucht ein Bild (`image_url`), den Titel, die Beschreibung und, wenn die Link-Regel es erlaubt, den Link zum Blogbeitrag. Die erste Zeile des Textes ist der Titel (höchstens 100 Zeichen), der Rest die Beschreibung (höchstens 500 Zeichen, inklusive Hinweis). Sind `PINTEREST_APP_ID` und `PINTEREST_APP_SECRET` beide gesetzt, erneuert der Adapter zuerst das Token über `POST /v5/oauth/token` mit `grant_type=refresh_token`. In diesem Modus ist `PINTEREST_ACCESS_TOKEN` das Refresh-Token. Ist nur eine der beiden optionalen Variablen gesetzt, gilt die Plattform als nicht konfiguriert. Fehlen beide, wird `PINTEREST_ACCESS_TOKEN` direkt als Bearer benutzt. Pinterest muss das Bild von der öffentlichen https-Adresse laden können.

## Tor

Ein Beitrag, der eine Regel verfehlt, wird als `rejected` gespeichert, mit den Gründen, und nie veröffentlicht. Geprüft werden: Plattform, Sprache, Länge, Zahl der Hashtags, Link-Regel (`none`, `own-site`, `allow`), Preis- und Rabattwörter, medizinische und Heilungsversprechen, konfigurierte Sperrwörter, der Pflicht-Hinweis je Sprache und Dubletten gegen jüngere Beiträge derselben Plattform und Sprache.

Obergrenzen: Facebook 5000 Zeichen und 10 Hashtags, Instagram 2200 und 30, LinkedIn 3000 und 5, YouTube 5000 und 15, TikTok 2200 und 5, Pinterest Titel 100 und Beschreibung 500 und 20 Hashtags.

Der Hinweistext steht in `aiNotice`. Der Eigentümer hat ihn am 2026-12-03 freigegeben (`aiNoticeReview`: `approved 2026-12-03`). Englisch: `Written by AI, assisted by {author}`. Französisch: `Rédigé par une IA, assisté par {author}`. `{author}` wird beim Speichern durch den Namen ersetzt, den `nextAuthor` diesem Beitrag zuweist. Beim Blog gilt derselbe Autor für beide Sprachen. Bei Social trägt jede Zeile ihren eigenen Autor, und der spätere Tor-Lauf liest `author_name`. Der ausgefüllte Satz liegt im Artikel in `body_md` und `body_html`; die Blogseite zeigt `body_html`. Ist der Name leer, bleibt der Hinweis leer, das Tor setzt `notice` und es wird nichts veröffentlicht. Ein stehen gebliebenes `{author}` fällt ebenfalls durch. Reel-Unterschriften lesen dieses Feld nicht. Sie stehen in `reels.json`. Der Eigentümer hat den dortigen Wortlaut am 2026-12-03 freigegeben.

## Autoren

`authors` ist eine Liste. Der erste Eintrag ist Salomon Owona mit `https://ndasi.com`. Der zweite ist der Geschäftsführer aus dem Impressum, mit Rolle und ohne erfundene URL. Der Eigentümer hat die Liste am 2026-12-03 bestätigt (`authorNote`: `confirmed 2026-12-03`).

Blog: ein Artikel in Englisch und Französisch bekommt denselben Autor. Der nächste Artikel nimmt den anderen Namen. Social: jeder einzelne Beitrag wechselt weiter, ausgehend vom zuletzt gespeicherten Autor. Der Name liegt auf `blog_posts` und `social_posts` und erscheint auf `/blog` und im JSON-LD `Article`. Derselbe Name füllt `{author}` im Hinweis dieser Zeile.

## Blog und Jobs

Öffentlich: `/blog`, `/blog/{slug}?lang=en|fr`, `/feed.xml`, JSON-LD, hreflang `en`/`fr`. Die Sitemap unter `/sitemap.xml` hängt veröffentlichte Beiträge an die bestehende Datei an. Ältere statische Artikel bleiben unter `/blog.html`.

`topicSource` in `tenants/<id>/social.json` hat `mode` `site`, eine optionale Seitenliste `pages`, `batchSize` (Standard 10) und `minOpen` (Standard 3). Der Job liest die genannten HTML-Dateien unter `tenants/<id>/public/` (Standard: Start, Leistungen, Über uns, FAQ, Projekte) und die aktiven Einträge der Tabelle `knowledge`. Pro Quelle liegt ein Hash in `topic_sources`. Ändert sich ein Hash, fällt eine Quelle weg, oder sind weniger als `minOpen` Themen offen, schlägt das Modell neue Themen vor. Ohne `DEEPSEEK_API_KEY` passiert dabei nichts und der Job antwortet weiter mit 200. Neue Zeilen haben `source` `site` und `source_key`. Ein offenes Thema, dessen Seite verschwunden oder geändert ist, wird `stale`. Manuelle Themen aus `/content` bleiben `manual` und werden zuerst genommen. Der Eigentümer kann dort „Themen neu aus Website laden“.

`/api/jobs/blog` erzeugt aus dem nächsten offenen Thema den Artikel und die Bildunterschriften. Der Prompt nennt den Firmennamen aus `legalName` und verlangt ihn im Text, im Auszug und in jeder Bildunterschrift, auf Englisch und Französisch, als fertigen Satz. Fehlt der Name oder steht `d'` oder `qu'` vor einem Namen, der mit einem Konsonanten beginnt, gilt der Entwurf als ungültig und wird einmal neu angefragt. Der Prompt nennt die Grenzen je Sprache, unter anderem `seoTitle` höchstens 70 und `seoDescription` höchstens 160 Zeichen. Zu lange SEO- und Kurzfelder werden an der Wortgrenze gekürzt. Ein Entwurf, der danach noch ungültig ist, wird einmal neu angefragt. `imageContext` in `social.json` beschreibt das Bild (Kamerun, West- und Zentralafrika). Dieser Text wird dem Cloudflare-Prompt vorangestellt. `blogSlot` ist die tägliche Blog-Uhrzeit in `Europe/Berlin`. Ein Thema mit `status` `error` und dem Vermerk `format` oder `generation failed` kommt wieder dran, solange `attempts` unter 3 liegt, nach den offenen Themen. Der Grund wird ohne Zugangsdaten geloggt. `/api/jobs/social` prüft die Warteschlange und versendet fällige Beiträge in den Sendezeiten aus `postingSlots` (`Europe/Berlin`). Beide verlangen denselben `Authorization: Bearer` mit `CRON_SECRET` wie `/api/jobs/deliver`. Fehlt `CRON_SECRET`, ist die Antwort 503. Kein Vercel-Cron. Der Auslöser für den Social-Job ist als systemd-Einheit gebaut: `tenant-social@.service` ruft den Job je Mandant auf, `tenant-social@.timer` alle 15 Minuten (`workers/tenant-reels/systemd/`, Muster wie `tenant-blog@`). Dazu gehört der Fehler-Reporter `ops/tenant_social_report.py` (Drop-in `tenant-social@.service.d/report.conf` + `tenant-social-report@.service`): Er meldet nur echte Fehler (kein Ergebnis, HTTP nicht 200, Job-Fehler) in einfacher deutscher Sprache an den zentralen Admin-Chat, nie an Mandanten. `deploy.sh` installiert die Einheiten deaktiviert und startet nichts. **Aktivierung erst nach Freigabe von Firmin und erst, wenn die Social-Zugangsdaten und `SOCIAL_*_ENABLED` in der App-Umgebung des Mandanten stehen** (heute stehen sie nur in den Worker-Umgebungen); echtes Posten braucht zusätzlich den Testmodus aus (Stufe 2). Das alte Crontab-Beispiel bleibt in `docs/CRON-CONTABO.md` und `ops/contabo/crontab.example` dokumentiert.

`DATABASE_URL` darf `?sslmode=require` tragen. Der Treiber `postgres` öffnet dann TLS und behält den Port aus der URL, auch 443 oder 54323. `sslmode=require` prüft das Zertifikat nicht (wie libpq). Das Lesen der URL wirft nicht. Details: `docs/TENANTS.md`.

`prepare-tenant` kopiert `config.json`, `social.json` und `reels.json` nach `generated/`. Diese Dateien hängen über einen Import im Serverless-Bundle. Fehlt die Laufzeitkopie unter `tenants/<id>/`, gilt die eingebettete Datei des gebauten Mandanten. Die HTML-Seiten für die Themenliste stehen zusätzlich in `outputFileTracingIncludes`, damit `tenants/<id>/public/*.html` in der Funktion liegt. Fehlt eine Seite, überspringt der Extractor sie.

## Offen für den Eigentümer

- Die Autorenliste und der Blog- und Social-Hinweis sind am 2026-12-03 freigegeben. Der Reel-Hinweiswortlaut ist ebenfalls am 2026-12-03 freigegeben.
- Platzhalter `TODO_` für Seiten, Kanäle und das Pinterest-Board durch die echten öffentlichen IDs ersetzen.
- Variablen je Plattform setzen. `SOCIAL_ENABLED` bleibt aus und `SOCIAL_TEST_MODE` an, bis ein Probelauf in der Übersicht geprüft ist.
- YouTube und TikTok brauchen eine Video-URL. Das generierte Bild geht an Facebook, Instagram und Pinterest.
- TikTok kann öffentliche Posts ablehnen, bis die App freigegeben ist.
- Pinterest lädt das Bild von der öffentlichen Website. Die Adresse muss von außen erreichbar sein.
- Der Social-Auslöser (systemd `tenant-social@`, alle 15 Minuten) ist gebaut, aber nicht aktiviert. Aktivierung ist ein eigener Freigabe-Schritt je Mandant; vorher müssen die Social-Zugangsdaten in der App-Umgebung stehen und die Platzhalter in `social.json` ersetzt sein.
