# Agenten-Änderungen

## 2027-01-01 – Blog-CSP: CSP jetzt auch auf den Request-Headern (Nonce-Stempeln)

- Was: `middleware.ts`: Die Blog-CSP wird zusätzlich auf die Request-Header gesetzt (`requestHeaders.set("Content-Security-Policy", csp)`); die Response-CSP bleibt unverändert. Neuer Test `tests/blog-csp-nonce.test.mjs` (Nonce-Kette Request = Response, Prefetch ohne CSP, Quelltext-Wache).
- Warum: Stand die CSP nur auf der Response, stempelte Next.js die Nonce in kein einziges gerendertes Skript (live geprüft: 0/53 auf /blog, 0/32 auf Artikelseiten). `'strict-dynamic'` blockierte dadurch alle Skripte – Blog-Liste und Artikel blieben endlos beim Lade-Skeleton stehen (Firmins Meldung 31.12., Browser-Beweis 01.01.). Das dokumentierte Next.js-Muster verlangt die CSP auf dem Request.
- Wo: nur `middleware.ts` + Test + dieser Eintrag (Klasse shared). Keine CSP-Abschwächung: kein `'unsafe-inline'`, `'strict-dynamic'` bleibt.
- Freigabe: Firmin, 01.01.2027 („Go: CSP-Nonce-Fix als PR bauen + ausrollen (Demo → NHY)").

## 2026-12-25 – NHY-Branding-Manifest auf enabled=true (Ersatz für PR #68)

- Was: `tenants/nhy/branding.json`: `enabled` auf `true` (Stand Server seit 15.12., `TR_BRANDING_ENABLED=1` in `/etc/tenant-reels/nhy.env`).
- Warum: Das Manifest soll den echten Stand zeigen; PR #68 (16.12.) war gegen den heutigen Main nicht mehr konfliktfrei mergebar und wurde frisch neu aufgesetzt.
- Wo: nur `tenants/nhy/branding.json` + dieser Eintrag. Kein Code, kein Server angefasst (das Manifest wird zur Laufzeit nicht gelesen; der Worker liest den Env-Schalter).
- Freigabe: Firmin, 25.12.2026 („Go: PRs #56/#68 prüfen, ggf. frisch aufsetzen + mergen").

## 2026-12-16 – ADTEC-Branding-Manifest: Outro-Prüfsummen nachgezogen

- Was: `tenants/adtec/branding.json`: SHA-256 und Größe von `outro-portrait.mp4` (11795c9c…, 363178 Byte) und `outro-landscape.mp4` (2ba1c531…, 446331 Byte) auf die Handle-Fassung vom 15.12. gesetzt. Außerdem `enabled` auf `true` (Stand Server seit 15.12., `TR_BRANDING_ENABLED=1`).
- Warum: Offener Folge-PR aus dem Branding-Rollout vom 15.12.
- Wo: `tenants/adtec/branding.json`. Kein Server angefasst. Werte aus `sha256sum`/`stat` auf dem Server, von Firmin am 16.12. im Chat mitgeteilt.
- Freigabe: Firmin, 15.12.2026 (nur PR). Kein Merge, kein Deploy.
- Status: Pull Request offen, nicht gemergt.

## 2026-12-16 – PR #70 gemergt + Worker-Sync: Musik-Genre-Rotation hält die 3-von-7-Grenze

- Was: `workers/tenant-reels/tenant_reels/music_plan.py`: `choose_music_plan` zählt nur die letzten `GENRE_WINDOW - 1` Posts (das Fenster von 7 bildet sich inkl. der neuen Wahl) – vorher kam ein Genre in ~4,5 % der Simulationen 4× in 7 Posts vor (erlaubt: 3×). Tests in `tests/test_music_plan.py` jetzt deterministisch (41 feste Seeds inkl. Seed 6, der den Fehler reproduzierte). Geteilter Worker-Code = alle Mandanten, Wirkung nur auf die Musik-Genre-Auswahl.
- Freigabe: Firmin, Hauptchat 16.12.2026 14:37: „#59 und #70 mergen + deployen".
- Status: **Rollout abgeschlossen 16.12.2026.** PR #70 per Squash gemergt → Main `6805b67e`. Worker-Sync: `music_plan.py` nach `/opt/tenant-reels/app/tenant_reels/` (Blob `67fb055c…` = Main verifiziert); Tests werden nicht auf den Server deployt. Backup `/root/backups/tenant_pr70_20261216_191609/` mit ROLLBACK.md. Beweis: Worker-Suite auf dem deployten Stand 154/154 grün; Demo-Smoke (render-fake, NHY-Env, Testmodus): `test_rendered`, 45,01 s, Branding applied, LABEL_GUARD ok, Musik-Genre über den neuen Code gewählt (hiphop via owona-music). NHY bleibt im Testmodus; erster ADTEC-Live-Lauf mit neuem Stand: 17.12. 10:30.

## 2026-12-16 – Blog-Bilder: Cloudflare-Rotation statt Einzelkonto (Fix images=failed)

- Was: `lib/content-gen.ts`: Die Bild-Erzeugung nutzt jetzt alle vollständigen Cloudflare-Zugangspaare (Primärpaar plus `CLOUDFLARE_ACCOUNT_ID_2..6`/`CLOUDFLARE_API_TOKEN_2..6`) in Reihenfolge und wechselt bei einem Fehlschlag (z. B. HTTP 429) auf das nächste Konto; `imagesConfigured` zählt ab einem vollständigen Paar. Neue Tests in `tests/content-gen.test.mjs` (Sammlung/Validierung/Entduplung, Wechsel bei 429, Aufgeben erst nach allen Konten). `.env.example` dokumentiert die optionalen Paare.
- Warum: Die Tenant-Blogs (ADTEC 07:45, NHY 08:35) meldeten seit 15.12. `images:"failed"`. Beleg: Beide Portal-Apps nutzten nur Konto 1 der serverweiten Sechs-Konten-Rotation; ein Probe-Aufruf aus beiden Containern lieferte HTTP 429, Cloudflare-Code 4006 („daily free allocation of 10,000 neurons used up") – das Tageskontingent war morgens bereits durch die anderen Verbraucher erschöpft. ADTEC und NHY teilten sich dasselbe Konto/Token (Hash-Abgleich).
- Wo: `lib/content-gen.ts`, `tests/content-gen.test.mjs`, `.env.example` (geteilter Code = alle Mandanten). Serverseitig zusätzlich nötig: Paare _2.._6 in den Coolify-Envs beider Apps setzen + Redeploy.
- Freigabe: Firmin, Hauptchat 16.12.2026 07:09/07:10: „Löse diese Probleme" / „Löse auch diese Probleme".
- Status: **Rollout abgeschlossen 16.12.2026** (Go: Firmin, Hauptchat 16.12.2026 10:06 + 10:24: „PR #69 mergen und deployen"). PR #69 gemergt → Main `329ed6a2` (Standard-Merge-Commit des MCP-Tools statt Squash; Blob `lib/content-gen.ts` = `ac6a57ab` verifiziert). Env-Paare _2.._6 in beiden Coolify-Apps gesetzt. **Achtung Token-Zuordnung:** Die serverweiten Env-Dateien benennen die Tokens versetzt – zu Konto N (≥2) gehört das Token unter dem Namen `TOKEN_{N+1}` (Beleg: Container-Smoke 401 bei 1:1-Übernahme nach Namen; Proben (Konto N, Token N+1) = HTTP 200 für N=2..6; om-api `cfCredentialSets` bildet dieselbe Zuordnung). In den Portal-Apps steht daher unter `CLOUDFLARE_API_TOKEN_N` das Quell-Token_{N+1}. Redeploys Demo → ADTEC → NHY auf `329ed6a2` finished; Smokes: ADTEC /health 200 + Container-Probe Failover Paar 1 = 429 → Paar 2 = 200 (Bild 516.687 B); NHY /health ok + Probe Paar 1 = 200 (Bild 1.152.943 B). Backup `/root/backups/tenant_blog_cf_rotation_20261216_122003/`. Offener Endbeweis: Blog-Läufe 17.12. 07:45/08:35 (images ok statt failed).

## 2026-12-16 – Reels Publish-only-Fix (PR #58): Merge + Rollout, Slots „idle / no job" behoben

- Was: PR #58 gemergt (main `68ce44e5`): Portal-Auswahl `selectClaimPick` beansprucht nach Ausleihen + fälligem Plan auch `rendered`-Zeilen mit Videodatei für einen reinen Veröffentlichungs-Durchlauf (publishOnly, 11-h-Abstand gilt); Worker lädt die gespeicherte Datei und postet ohne Re-Render, `skip_platforms` verhindert Doppelposts. Worker-Dateien (worker.py/publish.py/CHANGELOG.md) per Blob-SHA-Abgleich nach /opt/tenant-reels synchronisiert; Coolify-Redeploys Demo → ADTEC → NHY, Smokes grün.
- Warum: Gerenderte Reels wurden nie veröffentlicht (ADTEC 10:30 endete auf `rendered`, Slots 18:00/21:00 „idle / no job").
- Filter-Gegenprüfung: Der Pass fasst ausschließlich `rendered` an (SQL lädt `test_rendered` gar nicht; Worker postet im Testmodus nichts). Abweichender DB-Befund: Zeile `c3eae0e6` (EN, 11.12., `voice_mode=clone_salomon`) stand auf `rendered` statt `test_rendered` und wurde deshalb vor dem Rollout per Eigentümer-Hold auf `blocked` gesetzt, ebenso `f40c81a0` (FR, 12.12., ohne Branding-Outro; Neu-Render mit Testmodus-Beweis folgt, Freigabe erst nach QC). Latent in der NHY-DB: `f6f9d836` (clone_salomon, rendered) – NHY ist im Testmodus; vor einer NHY-Live-Schaltung holden/neu rendern.
- Beweis: Manueller ADTEC-Lauf 10:00 – Job `1925f374` (FR, rendered 15.12.) publish-only veröffentlicht: FB-Video 1982695553105197 / Post 122111493783569016, IG 18138192217749405, YouTube q2yrjP7qp7Y, Threads 18096734648433581; Portal-Zeile `published`. Melde-Lücke (vorbestehend): Worker übernimmt nur die Threads-ID in platform_ids, FB/IG/YT-IDs stehen in den Poster-State-Dateien und wurden in `external_ids` nachgetragen. ADTEC-Slot 10:30 danach erwartbar `idle` (Abstand ab der 10:01-Veröffentlichung); die geplante EN-Zeile geht am 17.12. 10:30 raus. NHY-Slot 11:30 regulär `test_rendered`.
- Freigabe: Firmin, Hauptchat 16.12.2026 07:09/07:10: „Löse diese Probleme" / „Löse auch diese Probleme" (Merge + Rollout für genau dieses Problem).
- Backup/Rollback: /root/backups/reels_publish_fix_20261216_080023/ (Worker-Altdateien, reels-Dumps, ROLLBACK.md); Details im SERVER-CHANGELOG 16.12.

## 2026-12-15 – NHY-Branding-Bug verkleinert (801×544 → 260×177), Manifest nachgezogen

- Was: `tenants/nhy/branding.json`: bug.png mit neuem SHA-256 `c00ee96b…` und 53985 Byte nachgezogen. Das Server-Asset `/opt/tenant-reels/assets/nhy/branding/bug.png` wurde bereits getauscht (identisch zum verkleinerten Master). Erster Versuch mit 470 px Breite scheiterte im Beweis-Lauf: Das hochformatige Badge ist dann noch 319 px hoch (Bug-Position x=48/y=64, Label-Text zentriert ab y=250) und verdeckte weiter die ersten Buchstaben des KI-Hinweises. Bei 260×177 endet der Bug bei y=241; zweiter Beweis-Lauf: `test_rendered`, 45,01 s (40,0 Reel + 5,0 Outro), branding applied, label_proof ok, Frame bei Sekunde 1 sichtgeprüft – „AI-generated voice" vollständig lesbar, End-Label frei.
- Warum: Bei der Branding-Aktivierung (PR #63) fiel auf, dass der NHY-Bug (801×544) in den ersten 3 s teilweise den KI-Hinweis überdeckte; der ADTEC-Bug (470×125, flach) ist unauffällig. Die Bildfläche des neuen NHY-Bugs (260×177 = 46.020 px) liegt nahe an ADTEC (58.750 px).
- Wo: `tenants/nhy/branding.json`; Server: `/opt/tenant-reels/assets/nhy/branding/bug.png`.
- Backup: `/root/backups/nhy_bug_fix_20261215_110725/` (altes Asset + ROLLBACK.md). Rollback = alte bug.png zurückkopieren (Hash `27d20f9d…`), kein Neustart nötig.
- Freigabe: Firmin, Hauptchat 15.12.2026 10:54: „NHY-Logo verkleinern + Beweis-Lauf".
- Status: Server-Asset aktiv (NHY weiter Testmodus, keine Veröffentlichung betroffen). Dieser PR zieht nur das Manifest nach; Merge erst mit Firmins Go. Offen: ADTEC-Manifest-Korrektur (Outro-Hashes der YouTube-Handle-Fassung vom 15.12.) als eigener tenant-only PR.

## 2026-12-15 – Intro/Outro-Branding tenant-reels: PRs #61–#63 gemergt, ausgerollt, aktiviert

- Was: Branding-Mechanismus (tenant_reels/branding.py: Klang-Logo + Logo-Bug am Anfang, Portrait-Outro am Ende, nach allen Reel-Gates, fail-closed) per PR #61 in den Worker; Mandanten-Manifeste tenants/adtec/branding.json (#62) und tenants/nhy/branding.json (#63). Worker-Sync der drei Dateien aus Main 10fa6e65 nach /opt/tenant-reels (Blob-SHA je Datei = Main). Assets je Mandant serverseitig in /opt/tenant-reels/assets/<tenant>/branding/ (SHA-256 gegen die Manifeste geprüft; ADTEC-Outros = aktuelle Handle-Fassung vom 15.12., Hashes 11795c9c…/2ba1c531… — Manifest-Nachtrag als Folge-PR offen). TR_BRANDING_ENABLED=1 in /etc/tenant-reels/adtec.env und nhy.env.
- Warum: Firmin stellte fest, dass Intros/Outros in zuletzt geposteten Videos fehlten oder veraltet waren, und ordnete das Einsetzen bei den Mandanten an.
- Wo: workers/tenant-reels/tenant_reels/{branding.py,config.py,worker.py}, tenants/{adtec,nhy}/branding.json; Server: /opt/tenant-reels/app, /opt/tenant-reels/assets/*/branding, /etc/tenant-reels/*.env.
- Backup: /root/backups/branding_rollout_20261215_064236/ (Alt-Dateien + Envs + ROLLBACK.md). Rollback = Flag je Env auf 0.
- Freigabe: Firmin, ADTEC-Chat 14.12.2026 20:53: „Branding-PRs #61–#63 mergen, ausrollen und aktivieren".
- Status: Aktiv für beide Mandanten. Proofs: Ring 0 Demo-Smoke + Ring 1 ADTEC + Ring 2 NHY je test_rendered 45,01 s (40,0 Reel + 5,0 Outro), branding applied, label_proof ok, Bug/Outro-Endbild sichtgeprüft. Formale Ring-1-Backzeit nicht abgewartet (ausdrückliches Beide-Mandanten-Go). Offene Befunde: FR-LABEL_GUARD-End-Frame-OCR bei NHY vorbestehend rot (KI-Hinweis sichtbar; Guard läuft vor dem Branding); NHY-Bug 801×544 überdeckt den KI-Hinweis anfangs teilweise (Verkleinerung als Asset-Tausch empfohlen).
- PRs: https://github.com/OwonaMedia/adtec-portal/pull/61 (Merge 890a8bfc), /pull/62 (Merge b88c4144), /pull/63 (Merge 10fa6e65).

## 2026-12-12 – Mandantenname aus Worker-Kommentaren entfernt (CI-Fix)

- Was: Fünf Textstellen in `workers/tenant-reels/` neutral umformuliert: zwei Beleg-Sätze im Worker-Changelog (Einträge 0.2.2 und 0.2.3), zwei Kommentare in `tenant_reels/render.py` und die Docstring von `tests/test_label_guard.py`. Statt eines Mandantennamens steht dort jetzt „Mandanten-…" bzw. „tenant …". Nur Text und Kommentare, kein Verhalten geändert.
- Warum: Der tenant-core-Test „Kerncode ausserhalb von tenants enthaelt keine Mandantennamen" war seit den LABEL_GUARD-PRs #46/#47 auf dem Main rot – als einziger Fehler der Suite (Baseline 134/135 in beiden Mandanten-Läufen). Dieselbe Regel hatte schon den alten PR #28 gestoppt; PR #48 erbte den roten Beleg.
- Wo: `workers/tenant-reels/CHANGELOG.md`, `workers/tenant-reels/tenant_reels/render.py`, `workers/tenant-reels/tests/test_label_guard.py`.
- Backup: Reine Textänderung im Repo; kein Server, keine Datenbank, keine Env angefasst. In `render.py` ist nur ein Kommentar geändert; der Worker-Sync fährt mit dem nächsten Worker-Deploy mit.
- Freigabe: Firmin, 12.12.2026 21:47 (Hauptchat): „Kleinen CI-Fix als PR bauen" – nur PR, kein Merge, kein Deploy.
- Status: Pull Request offen, nicht gemergt. Tests lokal: tenant-core 6/6 grün, volle Suite 135/135 in beiden TENANT_ID-Varianten (vorher 134/135), Worker-pytest 80 bestanden (Label-Guard 7).
- PR: https://github.com/OwonaMedia/adtec-portal/pull/49

## 2026-12-12 – DB-Härtung v2: Timeout 5 s + ein Retry (ersetzt #28)

- Was: `connect_timeout` 10 s → 5 s, neuer Helper `withDbRetry` (genau ein Retry, 500 ms, nur bei Verbindungsfehlern), angewandt nur auf `listPublished()`. Dazu 4 Unit-Tests. Frischer Neuansatz von PR #28 auf dem aktuellen Main; der erklärende Kommentar ist jetzt neutral formuliert (kein Mandantenname, keine Server-IP).
- Warum: Ein stockender Verbindungsaufbau zur Tenant-DB (CONNECT_TIMEOUT, 11.12.) ließ das Blog-Lade-Skeleton stehen statt der Fehlermeldung. Die rote CI von #28 ist aufgeklärt: Der Kommentar von #28 selbst nannte einen Mandantennamen in `lib/db.ts` und brach damit den tenant-core-Test („Kerncode enthält keine Mandantennamen", Treffer `lib/db.ts:NHY`, lokal nachgestellt: alter Head 109/110, alte Basis grün, Retry-Tests 4/4 grün).
- Wo: `lib/db.ts`, `lib/blog-read.ts`, `tests/db-retry.test.mjs`, `docs/ops/CHANGELOG-agents.md`.
- Backup: Keine Datenbank, kein DNS, kein Server angefasst.
- Freigabe: Firmin, 12.12.2026 21:29 („Beide PRs frisch neu aufsetzen (#81 + #28)") – nur PR-Bau, kein Merge/Deploy.
- Status: Pull Request offen, nicht gemergt. Lokale Tests: 138/139 (einziger Fehler vorbestehend aus #46, Worker-Dateien mit Mandantenname; Baseline Main 134/135).
- PR: https://github.com/OwonaMedia/adtec-portal/pull/48

## 2026-12-03 – Mandanteninhalt, Zeiten, Nummern, Reels

- Was: Blog und Bildunterschriften nennen den Firmennamen aus der Konfiguration. Fehlt er, oder ist die französische Elision falsch, wird einmal neu angefragt. `imageContext` setzt den Kamerun-Kontext für Cloudflare-Bilder. Die systemd-Drop-ins und das Crontab-Beispiel stehen auf Blog 07:45 (adtec) und 08:35 (nhy), Reels 10:30 und 18:00 (adtec) sowie 11:30 und 21:00 (nhy), `Europe/Berlin`. Die Reel-Timer bleiben deaktiviert und im Testmodus. Die Autorenliste ist `confirmed 2026-12-03`, der Reel-Hinweiswortlaut `approved 2026-12-03`. Neue nhy-Kundennummern beginnen mit dem Präfix aus der Konfiguration, alte `ADT`-Nummern bleiben gültig. Ein veröffentlichter Artikel legt eine Reel-Zeile an. Die Blogseite zeigt das Video. YouTube und TikTok in der Warteschlange übernehmen die Datei. `docs/TENANT-SYSTEM-PROMPT.md` beschreibt den Kern. README und HANDOFF nennen nicht mehr Limbewood.
- Warum: Firmin hat das am 2026-12-03 um 13:22 freigegeben.
- Wo: `lib/content-gen.ts`, `lib/social-service.ts`, `lib/reels-plan.ts`, `lib/reels-service.ts`, `lib/customer-no.ts`, `lib/assistant-core.ts`, `tenants/*/social.json`, `tenants/*/reels.json`, `tenants/*/config.json`, `docs/TENANT-SYSTEM-PROMPT.md`, `workers/tenant-reels/`, `ops/contabo/crontab.example`.
- Backup: Keine Datenbank, kein DNS, kein Server, keine Vercel-Variablen angefasst. Bestehende Kundennummern werden nicht umgeschrieben.
- Freigabe: Autorenliste und Reel-Hinweiswortlaut am 2026-12-03. Die Umgebungsvariablen `REELS_ENABLED` und `REELS_TEST_MODE` bleiben im Code bei den bisherigen Vorgaben.
- Status: Pull Request offen, nicht gemergt.
- Umgebung: Produktion je Mandant braucht für echte Reels `REELS_ENABLED=1` und `REELS_TEST_MODE=0`. Das setzt dieser Lauf nicht.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/13

## 2026-12-03 – SEO-Länge im Blog-Job

- Was: Der Blog-Job hat den ersten Entwurf verworfen, weil `seoDescription` 163 Zeichen hatte (Grenze 160), und das Thema auf `error` gesetzt. Der Prompt nennt die Feldgrenzen für Englisch und Französisch. SEO- und Kurzfelder werden an der Wortgrenze gekürzt. Ein weiterhin ungültiger Entwurf wird einmal neu erzeugt. `content_topics.attempts` zählt Fehlversuche. Offene Themen kommen zuerst, danach Fehler mit `format` oder `generation failed`, solange `attempts` unter 3 liegt. So laufen die zwei bereits fehlgeschlagenen Themen wieder, ohne einen Datenbankeingriff.
- Warum: Die Ablehnung war eine Länge, kein Qualitätsfehler. Das Thema blieb liegen, weil der Job nur `open` genommen hat.
- Wo: `lib/content-gen.ts`, `lib/social-service.ts`, `lib/topic-source.ts`, `migrations/0024_topic_attempts.sql`, `docs/SOCIAL.md`.
- Backup: Keine Datenbank, kein DNS, kein Server, keine Vercel-Variablen angefasst. Die Migration fügt nur eine Spalte mit Standard 0 an.
- Freigabe: Keine.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/12

## 2026-12-03 – Blog-Job 500 auf Vercel

- Was: `POST /api/jobs/blog` antwortete in Produktion mit HTTP 500 `{ok:false}` nach etwa 80 ms, ohne Datenbank und ohne Modell. Die Funktion las `tenants/<id>/social.json` über `process.cwd()`, und diese Datei fehlte im Serverless-Trace. Konfiguration hängt jetzt am Build-Import aus `generated/`. HTML-Seiten und JSON des gebauten Mandanten stehen in `outputFileTracingIncludes`. Job-Routen loggen Name, Meldung und die ersten Stack-Zeilen ohne Zugangsdaten und antworten mit `{ok:false, error}` (`config`, `database` oder `failed`). Der Themen-Extractor wirft bei fehlenden Seiten nicht. `sslmode=require` auf Port 54323 setzt TLS, ohne beim Lesen der URL zu werfen.
- Warum: Der Trace der Blog-Route enthielt `config.json`, aber nicht `social.json` und keine HTML-Seiten. `loadSocialConfig` läuft vor dem Datenbankzugriff und hat die fehlende Datei als Ausnahme geworfen. Der Catch hat nur „blog job failed“ geschrieben.
- Wo: `lib/bundled-tenant.ts`, `lib/job-log.ts`, `next.config.mjs`, `scripts/prepare-tenant.mjs`, `scripts/check-trace.mjs`, `app/api/jobs/`, `app/api/reels/`, `lib/topic-source.ts`, `docs/SOCIAL.md`.
- Backup: Keine Datenbank, kein DNS, kein Server, keine Vercel-Variablen angefasst.
- Freigabe: Keine.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/10
- PR: https://github.com/OwonaMedia/adtec-portal/pull/10

## 2026-12-03 – Themen aus der eigenen Website

- Was: Blog-Themen kommen aus den HTML-Seiten des Mandanten und aus `knowledge`, mit Hash in `topic_sources`. Der Blog-Job füllt nach, wenn sich eine Quelle ändert oder zu wenig offene Themen da sind. Manuelle Themen bleiben vorrangig. Der KI-Hinweis für Blog und Social ist freigegeben: Englisch „Written by AI, assisted by {author}“, Französisch „Rédigé par une IA, assisté par {author}“. `{author}` wird durch den Autor ersetzt, den die bestehende Rotation diesem Beitrag zuweist. Ein leerer Name sperrt die Veröffentlichung. `DATABASE_URL` mit `sslmode=require` schaltet TLS im Treiber `postgres` ein und behält den Port, auch 443.
- Warum: Die Liste soll den eigenen Leistungen folgen und sich mit der Website ändern, statt fest im Seed zu stehen. Der Eigentümer hat den Hinweis am 3. Dez 2026 freigegeben. Die Datenbank auf Contabo spricht TLS auf Port 443.
- Wo: `migrations/0023_topic_sources.sql`, `lib/topic-source.ts`, `lib/topic-refresh.ts`, `lib/caption-gate.ts`, `lib/db.ts`, `scripts/pg-options.mjs`, `tenants/*/social.json`, `docs/SOCIAL.md`, `docs/TENANTS.md`, `/content`.
- Backup: Keine Datenbank, kein DNS, kein Server, keine Vercel-Variablen angefasst.
- Freigabe: KI-Hinweis `approved 2026-12-03`. Die Autorenliste trägt weiter `TODO_OWNER_CONFIRM`. Die Reel-Hinweise in `reels.json` sind ein eigenes Feld und bleiben `TODO_OWNER_REVIEW`.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/7

## 2026-12-03 – Reels

- Was: Tabelle `reels`, Planer nach einem veröffentlichten Blogartikel, Stimmregel, Tor für Kurzvideos, Worker-API `GET /api/reels/next` und `POST /api/reels/:id/result`, Reiter unter `/content`, `tenants/<id>/reels.json`. Rendern bleibt auf dem Contabo-Worker.
- Warum: Kurze Videos sollen dieselben Autoren und dasselbe Tor nutzen, ohne ffmpeg auf Vercel. Ein Stimmklon nur für Salomon Owona auf Englisch.
- Wo: `migrations/0022_reels.sql`, `lib/reels-voice.ts`, `lib/reels-gate.ts`, `lib/reels-service.ts`, `app/api/reels/`, `docs/REELS.md`.
- Backup: Keine Datenbank, kein DNS, kein Server, keine Vercel-Variablen angefasst. Kein Crontab-Eintrag für das Rendern.
- Freigabe: Keine. `REELS_ENABLED` bleibt aus, `REELS_TEST_MODE` an. Der Hinweis trägt `TODO_OWNER_REVIEW`.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/3

## 2026-12-03 – Blog und Social

- Was: Öffentlicher Blog (`/blog`, `/blog/[slug]`, RSS, Sitemap, JSON-LD, hreflang), Themen, Qualitäts-Tor, Adapter für Facebook, Instagram, YouTube, LinkedIn, TikTok und Pinterest, Jobs `/api/jobs/blog` und `/api/jobs/social`, Übersicht `/content`. Autoren rotieren zwischen der Liste in `social.json`. Versand standardmäßig aus, Testmodus standardmäßig an.
- Warum: Beiträge sollen ohne manuellen Freigabeschritt entstehen und nur durchgehen, wenn das Tor nichts zu beanstanden hat.
- Wo: `migrations/0021_blog_social.sql`, `lib/caption-gate.ts`, `lib/social-adapters.ts`, `lib/social-service.ts`, `tenants/*/social.json`, `docs/SOCIAL.md`, `docs/CRON-CONTABO.md`, `ops/contabo/crontab.example`.
- Backup: Keine Datenbank, kein DNS, kein Server, keine Vercel-Variablen angefasst. Das Cron-Beispiel ist nicht installiert.
- Freigabe: Keine. Platzhalter und die markierten TODO-Zeilen bleiben beim Eigentümer.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/2

## 2026-12-03 – Cron von Vercel nach Contabo

- Was: Zeitplan aus `vercel.json` entfernt. `/api/jobs/deliver` und `/api/health` prüfen `Authorization: Bearer` gegen `CRON_SECRET` zeitkonstant. Fehlt die Variable, antwortet der Versand mit 503. Beispiel für den Contabo-Cron in `docs/CRON-CONTABO.md` und `ops/contabo/crontab.example`.
- Warum: Keine Vercel-Crons und kein Vercel Pro. Der Hobby-Deploy soll nicht am Minuten-Cron scheitern. Der Aufruf kommt vom Server, nach Freigabe.
- Wo: `vercel.json`, `lib/cron-auth.ts`, `app/api/jobs/deliver/route.ts`, `app/api/health/route.ts`, `docs/CRON-CONTABO.md`, `ops/contabo/crontab.example`, `docs/TENANTS.md`, `docs/UEBERGABE.md`.
- Backup: Keine Datenbank, kein DNS, kein Server, keine Vercel-Einstellungen angefasst. Das Beispiel ist nicht installiert.
- Freigabe: Keine. Firmin hat den Weg entschieden, die Einrichtung am Server bleibt offen.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/1

## 2026-12-03 – Telegram-Nutzername je Mandant

- Was: Öffentlicher Telegram-Nutzername in `tenants/<id>/config.json` (`telegramUsername`). Start-Link liest ihn von dort. Token und Webhook-Geheimnis bleiben Umgebungsvariablen.
- Warum: Der Nutzername ist kein Geheimnis und unterscheidet die Mandanten. Tokens gehören nicht ins Repo.
- Wo: `tenants/adtec/config.json`, `tenants/nhy/config.json`, `app/c/actions.ts`, `lib/tenant.ts`.
- Backup: Keine Datenbank, kein DNS, keine Vercel-Variablen angefasst.
- Freigabe: Keine. Kein Livegang.
- Status: Pull Request offen, nicht gemergt.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/1

## 2026-12-03 – Kern statt Kopie

- Was: Ein Repo mit `TENANT_ID`, Konfiguration und Seeds unter `tenants/<id>/`, gemeinsame Module ohne Mandantennamen. Paketname `portal-core`. Cron in `vercel.json`. Migrationen in Preview aus. Isolationstest und STOP-Tests.
- Warum: Der zweite Mandant war eine Textkopie und hatte französische Elisionsfehler. Jeder Mandant soll aus derselben Vorlage mit eigener Datenbank entstehen.
- Wo: `tenants/`, `lib/tenant.ts`, `scripts/migrate.mjs`, `scripts/prepare-tenant.mjs`, `docs/TENANTS.md`, Migrationskommentare `0002`, `0006`, `0012`–`0014`, `0019`, `0020`.
- Backup: Keine Echtdatenbank angefasst. Bestehende `schema_migrations`-Einträge laufen nicht erneut, weil nur der Dateiname gespeichert wird.
- Freigabe: Keine. Kein Livegang, kein DNS, keine Schlüssel, keine Vercel-Einstellungen.
- Status: Pull Request offen, nicht gemergt. Blockiert für Livegang, solange der Nachweisspeicher in `docs/TENANTS.md` offen ist.
- PR: https://github.com/OwonaMedia/adtec-portal/pull/1
