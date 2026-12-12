# Release-Runner (Teil 2 der Ring-Automatisierung)

Stand: 12.12.2026 · Regelwerk: `docs/ROLLING-RELEASE.md` (Klassifizierung + Ringe, Teil 1, PR #37).
Dieser PR ist auf PR #37 gestapelt (Branch-Basis = `feature/release-train-classification`),
weil der Runner `scripts/classify-changes.mjs` und `scripts/check-migrations.mjs` aus Teil 1
unverändert wiederverwendet. Nach dem Merge von #37 wird dieser PR auf `main` umbasiert.

> **Warum serverseitig, nicht als GitHub-Action:** Die Mandanten-Apps laufen komplett
> auf dem Contabo-Server (Coolify). GitHub ist nur das Code-Depot. Klassifizierung und
> Ring-Steuerung laufen deshalb hier im Runner auf dem Server – der Classify-Workflow
> aus Teil 1 ist dafür nicht nötig (sein Blocker, die fehlende `workflows`-Berechtigung
> der GitHub-App, blockiert den Runner nicht).

## 1. Was der Runner tut

Ein Release = ein Ziel-Commit (neuer `main`-Stand) + je Mandant der aktuell laufende Commit.

1. **Diff + Klasse:** Dateiliste alt→neu wird mit `classify-changes.mjs` klassifiziert
   (nach Pfad, nie nach Absicht).
2. **Routing:**
   - `tenant-only:<X>` → nur dieser Mandant (Deploy + Smoke), kein Ring-Lauf für andere.
   - `tenant-multi` → jeder geänderte Mandant, sequenziell.
   - `shared` / `shared+expand` / `platform` / `mixed-approved` → Ring 0 Demo → Ring 1 ADTEC → Ring 2 NHY.
   - `mixed` (blockiert) → Abbruch mit Meldung, kein Deploy.
   - `none` (nur Doku/Meta) → nichts zu tun.
3. **Migrationen:** Bei `migrations/**` im Diff läuft zuerst der Migrations-Linter
   (`check-migrations.mjs`, Expand-only; rot = Abbruch vor jedem Deploy). Vor dem Deploy
   jedes Mandanten läuft der bestehende Schritt `npm run release:migrate`
   (prüft selbst den Backup-Nachweis: frischer Dump < 24 h in `/root/backups/tenant-pg/<tenant>/`;
   `MIGRATE_ON_BUILD=0` in den Builds bleibt unverändert).
4. **Je Ring:** Deploy über Coolify auslösen → Smoke (`/health` mit status ok +
   erwarteter Schema-Version, Kernseiten `/`, `/blog`, `/login` je 200).
   Smoke rot → **Halt + Rollback** (Redeploy des vorigen Commits dieses Mandanten).
   Das Schema rollt nie zurück (Expand-only macht das sicher).
5. **Backzeiten (Konfiguration in `scripts/release-train/config.mjs`):**
   - Ring 2 startet erst nach Ring-1-Backzeit: **≥ 4 Arbeitsstunden** (Mo–Fr 08–18 Uhr
     Europe/Berlin) **und ≥ 1 echter Nutzungszyklus** (z. B. ein echter Blog-Lauf;
     der Aufrufer meldet die Zahl per `--usage-cycles`).
   - Nach dem letzten Ring-2-Deploy gilt das Release erst **+24 h** später als „fertig".
6. **Zustand + Protokoll:** Der Runner hält seinen Stand in einer JSON-Zustandsdatei
   (Release, Klasse, je Schritt Status/Smoke/Rollback, Backzeit-Zähler, Zeitstempel)
   und setzt beim nächsten Aufruf exakt dort fort (idempotent, Lock gegen Doppelläufe).
   Je Lauf gibt es eine menschenlesbare Kurzzeile im einfachen Meldungs-Stil
   (Was ist passiert? Gut oder schlecht? Muss ich etwas tun?) – ein Telegram-Versand
   ist in diesem Schritt bewusst **nicht** eingebaut.

## 2. Bedienung

```bash
# Trockenlauf (STANDARD – deployt nichts, Smoke wird nicht echt ausgefuehrt):
node scripts/release-train/cli.mjs --target <neuer-main-commit> \
  --from <alter-commit> --to <neuer-commit> \
  --current demo=<sha>,adtec=<sha>,nhy=<sha> \
  --state /var/lib/release-train/state.json

# Live (nur auf dem Server, nur mit Firmins Go):
... --live [--expected-schema 0029]

# Fortsetzen nach Backzeit / Nutzungszyklus melden:
... --usage-cycles 1

# Angehaltenes Release von Hand wieder anstossen:
... --resume
```

Exit-Codes: `0` ok / wartet (Backzeit) / Trockenlauf ok · `2` angehalten oder
abgebrochen · `3` Lock belegt (ein Lauf ist aktiv).

Optionen: `--files <datei>` statt `--from/--to` (Dateiliste zeilenweise),
`--labels mixed-approved` (nur Firmin), `--config <json>` (Mandanten-/Backzeit-Overrides),
`--expected-app <version>` (zusätzlicher /health-Abgleich, wenn /health eine Version liefert).

## 3. Konfiguration je Mandant

| Mandant | Ring | Health-Basis (intern) | Webhook-Env (Name) | Token-Env (Name) |
|---|---|---|---|---|
| demo | 0 | `http://demo.coolify.local` | `RT_DEMO_COOLIFY_WEBHOOK_URL` | `RT_DEMO_COOLIFY_TOKEN` |
| adtec | 1 | `http://adtec.coolify.local` | `RT_ADTEC_COOLIFY_WEBHOOK_URL` | `RT_ADTEC_COOLIFY_TOKEN` |
| nhy | 2 | `http://nhy.coolify.local` | `RT_NHY_COOLIFY_WEBHOOK_URL` | `RT_NHY_COOLIFY_TOKEN` |

Deploy-Aufruf (Zielbild): `POST <Webhook-URL>`, Header `Authorization: Bearer <Token>`
(falls gesetzt), JSON-Body `{ "commit": "<ziel>", "tenant": "<id>", "rollback": false }`.
Rollback = gleicher Aufruf mit vorigem Commit + `"rollback": true`.
**Offen (bei Aktivierung gegen unsere Coolify-Version zu verifizieren):** ob der
Coolify-Webhook einen Commit pinnt oder den Branch-Stand baut, und die exakte
Webhook-URL je App (Coolify: App → Deploy/Webhook). Werte stehen **nie** im Repo.

## 4. Sicherheitsregeln

- **Keine Secrets** im Repo, in der Zustandsdatei oder im Log: Der Runner liest
  Webhook-URLs/Tokens nur aus Env-Variablen und gibt sie nie aus.
- **Trockenlauf ist Standard.** Live nur mit `--live` und Firmins Go.
- **Lock:** Parallele Läufe sind ausgeschlossen; ein Lock älter als 30 Min gilt
  als Leiche eines abgestürzten Laufs und wird ersetzt (der Zustand selbst bleibt
  durch atomares Schreiben (tmp + rename) immer lesbar).
- **Halt ist klebrig:** Ein angehaltenes Release läuft ohne `--resume` nie weiter.
- Der Runner läuft auf dem Server als root (systemd) – nur dort, nie aus dem Chat heraus live.
- Migrationen nur expand; der Linter ist Teil des Laufs, kein optionales Extra.

## 5. Dateien

| Datei | Zweck |
|---|---|
| `scripts/release-train/cli.mjs` | Einstieg, Argumente, echte Deps (git diff, release:migrate) |
| `scripts/release-train/runner.mjs` | Kern: Routing, Ablauf, Halt/Rollback, Backzeit-Gates, Protokoll |
| `scripts/release-train/config.mjs` | Mandanten, Ringe, Backzeiten, Arbeitszeit-Rechner |
| `scripts/release-train/coolify.mjs` | Deploy-/Rollback-Schnittstelle (Webhook, Env-basiert) |
| `scripts/release-train/smoke.mjs` | /health + Kernseiten |
| `scripts/release-train/state.mjs` | Zustandsdatei (atomar) + Lock |
| `tests/release-train.test.mjs` | Tests mit Mocks (Routing, Halt/Rollback, Fortsetzung, Linter) |

## 6. Aktivierung auf dem Server (späterer Schritt, NICHT Teil dieses PR)

1. PR #37 + dieser PR gemergt (Firmins Go), Server-Checkout auf neuem `main`.
2. Backup unter `/root/backups/release_train_<zeitstempel>/` + ROLLBACK.md, Changelog-Eintrag.
3. Je Coolify-App (demo, adtec, nhy): Deploy-Webhook aktivieren, URL + Token in eine
   root-only Env-Datei (`/etc/release-train/runner.env`, 0600) eintragen – Werte nie ausgeben.
   **Dabei verifizieren:** Commit-Pinning des Webhooks (s. §3); falls der Webhook nur den
   Branch baut, Rollback-Strategie anpassen (vorigen Commit per Branch-Stand) und hier nachtragen.
4. Zustandsverzeichnis `/var/lib/release-train/` anlegen.
5. Erster Lauf von Hand im Trockenlauf gegen ein echtes Release, Protokoll prüfen.
6. systemd-Timer `release-train.timer` (alle 30 Min): prüft, ob `main` weiter ist als der
   zuletzt protokollierte Stand, und ruft die CLI sonst ohne Diff-Argumente zur
   Fortsetzung auf (Backzeiten/Halts). Timer-Einrichtung ist ein eigener Server-Schritt
   mit eigenem Go – hier nur dokumentiert, **nicht eingerichtet**.
7. PROJEKTKARTE + SERVER-CHANGELOG aktualisieren.
