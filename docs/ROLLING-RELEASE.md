# Rolling Release – Klassifizierung und Ring-Automatisierung

Stand: 12.12.2026 · Teil 1 (Klassifizierung im Repo). Der serverseitige Release-Runner
(Ring-Deploys per Coolify-Webhook) ist Teil 2 und noch nicht gebaut – bis dahin gelten
die Ring-Regeln hier als Ablauf-Vorgabe fuer den manuellen Deploy nach Merge-Go.

## 1. Klassifizierung: nach Pfad, nie nach Absicht

Jede Aenderung wird aus dem PR-Diff automatisch klassifiziert
(`scripts/classify-changes.mjs`, Workflow `.github/workflows/classify.yml`,
Labels aus `.github/labeler.yml`). Ein Fix „fuer ADTEC", der `app/` anfasst,
ist eine **shared**-Aenderung – egal, was die Absicht war.

| Klasse | Ausloeser (Pfade) | Tests | Ringe | Menschliche Gates | Flag-Pflicht |
|---|---|---|---|---|---|
| `tenant-only:<X>` | nur `tenants/X/**` | Mandanten-Konfig + Boot mit X-Konfig | Demo-Kopie von X → nur X | keine (Firmin wird informiert) | nein |
| `tenant-multi` | nur `tenants/**`, mehrere Mandanten | wie oben, je Mandant | jeder geaenderte Mandant, sequenziell | keine | nein |
| `shared` | `app/`, `lib/`, `components/`, `scripts/`, `workers/`, `public/`, `tests/`, gemeinsame Basis | volle Testsuite | 0 → 1 → 2 | vor Ring 2 | bei riskantem Pfad: ja |
| `shared+expand` | shared + `migrations/**` (nur expand) | volle Suite + Migrations-Linter | 0 → 1 → 2 | vor Ring 1 und vor Ring 2 | im Einzelfall |
| `migration (contract)` | DROP/RENAME/Verschaerfung | volle Suite + Nachweis: Vor-Release voll auf Ring 2 | 0 → 1 → 2, eigenes Release | vor **jedem** Ring, nur Firmin | n/a |
| `platform` | `.github/**`, Lockfiles, Root-Config (z. B. `package.json`, `next.config.mjs`, `.env.example`) | volle Suite + Workflow-Review | 0 → 1 → 2 | vor Ring 1 und vor Ring 2 | n/a |
| `mixed` | geteilte Pfade + `tenants/**` gemischt | – | **blockiert** | – | – |
| `mixed-approved` | wie mixed, mit Label `mixed-approved` | volle Suite | wie `shared` (0 → 1 → 2) | Label vergibt **nur Firmin** | ja, Standard aus ausser Ziel-Mandant |

### Mixed wird geteilt, nicht gemergt

1. **PR-A (shared, ohne Verhaltensänderung):** Refactoring / neuer Code-Pfad hinter
   Mandanten-Flag, Standard **aus**.
2. **PR-B (tenant-only):** nur `tenants/<id>/` (Konfig/statische Dateien) → deployt nur dorthin.
3. **PR-C (Enablement, winzig):** Flag/Konfig fuer genau einen Mandanten umlegen.
   Kleinster Diff, billigster Rueckbau.

### Expand-only fuer Migrationen

Pro Release nur **expand** (ADD COLUMN/TABLE/INDEX, nullable oder mit Default).
**Contract** (DROP, RENAME, NOT-NULL-Verschaerfung) fruehestens im **uebernaechsten**
Release, als eigene Migration, wenn das Vor-Release voll auf Ring 2 steht.
Der Migrations-Linter (`scripts/check-migrations.mjs`) erzwingt das fuer neue
Migrationen im PR. Grund: Ein Ring-Rollback redeployt nur den vorigen Commit –
das Schema rollt **nie** zurueck. Alter Code muss auf dem neuen Schema laufen.

### Inhalte sind nie Teil eines Releases

Blog-Beitraege, Reel-Inhalte, Captions, Kundendaten laufen ueber CMS/Jobs,
nie ueber einen Code-Release. Geteilt rollt nur die Infrastruktur
(Pipeline, Posting-Mechanik, Zeitplaene, Stimmen/Engines, Blog-System).

## 2. Ring-Ablauf (nach Merge auf `main`)

| Ring | Ziel | Gate zum naechsten Ring |
|---|---|---|
| Ring 0 | Demo-Mandant (`demo.coolify.local`, nur intern) | Smoke-Test gruen (Start, Login, Blog, `/health` mit App- + Schema-Version) – Pflicht |
| Ring 1 | ADTEC (Pilot) | Backzeit **≥ 4 Arbeitsstunden** + **≥ 1 echter Nutzungszyklus** (z. B. ein echter Blog-/Reel-Lauf), Gesundheit gruen |
| Ring 2 | Rest (NHY, spaeter weitere), **sequenziell**, ein Mandant nach dem anderen | **+24 h** nach Ring 1, dann je Mandant Smoke + Gesundheit |

**Halt + Rueckbau:** Schlaegt ein Smoke-Test fehl, haelt der Zug automatisch an.
Rueckbau = Redeploy des vorigen Commits auf dem betroffenen Ring (Schema bleibt,
s. expand-only). Wiederanlauf nur von Hand. Jeder Lauf wird protokolliert:
Commit-Stand, Ring-Zeiten, Gesundheits-Ergebnis.

## 3. Rollen

- **Agent (Muse):** PRs anlegen, Klassifizierung laufen lassen, Ring 0 → Ring 1
  foerdern, bei rotem Gate automatisch zurueckbauen und melden.
- **Nur Firmin:** Label `mixed-approved`, Freigabe fuer Ring 2, Contract-Migrationen,
  Flag-Overrides fuer Produktiv-Mandanten, jedes Merge-/Deploy-Go nach den festen Regeln.

## 4. Technische Fallen (nicht wiederholen)

- **Kein workflow-level `paths:`-Filter** auf einem Required Check: Setzt der
  Workflow aus, bleibt der Check ewig `pending` und blockiert jeden Merge.
  Darum laeuft `classify.yml` immer; Auswahl ueber Job-`if:`; ein Aggregat-Check
  `ci-gate` mit `if: always()` ist der einzige Required Check fuer die Klassifizierung.
- Der Classify-Workflow liest seine Skripte aus dem PR-Stand – ein PR koennte sein
  eigenes Gate abschwaechen. Gegenmittel: Workflow-/Skript-Aenderungen sind Klasse
  `platform` und brauchen menschliches Review vor dem Merge.
- Flag-Schulden vermeiden: Jedes Flag bekommt Besitzer + Ablaufdatum; Entfernen
  ist ein eigener, geplanter PR-Typ.
- Canary ohne echten Verkehr beweist nichts: Ring 1 braucht den echten
  Nutzungszyklus, nicht nur den synthetischen Smoke von Ring 0.

## 5. Offen (Teil 2, serverseitig)

- Release-Runner auf dem Server: Merge-Webhook → Backup → `release:migrate` →
  Deploy je Ring → Smoke → Beobachten, als ein automatisierter Ablauf.
- Coolify-Auto-Deploy/Webhooks je Mandanten-App (Demo, ADTEC, NHY) statt Redeploy von Hand.
- `/health` liefert bereits App- + Schema-Version (Stand 0028) – der Runner pollt sie als Gate.
- Automatisches Lauf-Protokoll (Commit, Ring-Zeiten, Gesundheit) in die Projektkarte/Changelog.
