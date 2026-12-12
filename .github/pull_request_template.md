## Was + Warum

<!-- Ein Satz: Was aendert dieser PR und warum? Ein PR = ein Thema. -->

## Klassifizierung (Pflicht – der Bot prueft)

Der Classify-Workflow setzt Klasse + Labels automatisch (`.github/workflows/classify.yml`).
Trage hier dieselbe Klasse ein; weicht sie ab, gilt die des Bots.

- [ ] `tenant-only:<id>` – nur `tenants/<id>/**`
- [ ] `tenant-multi` – nur `tenants/**`, mehrere Mandanten
- [ ] `shared` – nur geteilter Code (`app/`, `lib/`, `components/`, `scripts/`, gemeinsame Basis)
- [ ] `shared+expand` – wie shared, plus neue Migration (nur expand)
- [ ] `platform` – `.github/**`, Lockfiles, Root-Config
- [ ] `mixed` – geteilt + Mandant gemischt → **blockiert**: in zwei PRs teilen oder `mixed-approved` von Firmin einholen

**Betroffene Mandanten:** <!-- adtec / nhy / demo / alle -->

## Migrationen

- Phase: <!-- keine / expand / contract -->
- Contract nur als eigenes Release und nur mit Firmins Freigabe (fruehestens uebernaechstes Release nach dem Expand).

## Feature-Flag (falls riskanter Shared-Change)

- Flag-Name: <!-- z. B. reels_new_player – oder "keins noetig" -->
- Standard: **aus** fuer alle Mandanten; Aktivierung je Mandant in einem eigenen, kleinen PR.

## Rollback-Plan

<!-- Welcher vorige Commit wird redeployt? Schema wird NIE zurueckgerollt (expand-only). -->

## Selbstpruefung (Pflicht)

- Was passiert im Fehlerfall?
- Kann sich etwas Sicherheitsrelevantes verschlechtern (Login, Passwort, Zahlungen)?
- Welche Annahmen sind ungetestet?
