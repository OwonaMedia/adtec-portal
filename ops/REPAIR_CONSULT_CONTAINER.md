# C3 im Mandanten-Container: Zugang zum geteilten Repair-Modul

Stand: Repair-Liste Nr. 29, Teil B (Firmin-Go Hauptchat 22.12.2026 22:40).
Die Blog-Cover-Repair (PR #89) konsultiert vor dem Zweitdurchlauf das
geteilte Modul `repair_consult.py` über `ops/repair_consult_bridge.py`
(JSON über stdin/stdout, Aufrufer `lib/repair-consult.ts`). Damit das im
App-Container funktioniert, braucht es drei Dinge:

1. **Python-3-Laufzeit im Image** – liefert `nixpacks.toml`
   (`[phases.setup] nixPkgs = ["nodejs_22", "python3"]`). Die Liste ersetzt
   die Provider-Liste der Setup-Phase, deshalb steht Node 22 ausdrücklich
   mit drin (erster Demo-Build ohne Node-Eintrag scheiterte mit
   „npm: command not found"). Bewacht durch
   `tests/repair-container-access.test.mjs`.
2. **Modul-Mount (Coolify Persistent Storage, je App)** – das Modul wird
   NICHT ins Repo oder Image kopiert (eine Quelle der Wahrheit):
   - Host `/opt/repair_consult.py` → Container `/opt/repair_consult.py`
     (Brücke lädt per Default aus `/opt`; Deploy des Moduls schreibt die
     Host-Datei immer **in-place**, damit der Bind-Mount die neue Version
     sieht – nie per Umbenennen ersetzen).
   - Host `/opt/repair-memory` → Container `/opt/repair-memory`
     (Gedächtnis-Ablage des Moduls; je System-ID `tenant-<id>` ein eigenes
     Unterverzeichnis mit eigener SQLite-Datei – Mandanten strikt getrennt).
3. **Umgebung je App** – `REPAIR_CONSULT_MODE=shadow` (nie `enforce` ohne
   eigenes Go). Das Modul liest zusätzlich `DEEPSEEK_API_KEY` aus der
   Umgebung des App-Prozesses; ohne Schlüssel endet die Konsultation
   ehrlich mit `deepseek_failed` (Quellen werden trotzdem abgerufen und
   der Beleg persistiert). Der Schlüssel wird vom Eigentümer serverseitig
   eingetragen, nie über Chat oder Repo.

## Beweis im Container

```sh
python3 --version
md5sum /opt/repair_consult.py   # = Host-Datei
echo '{"op":"consult","system":"tenant-nhy","signature":"cover_generation_failed","symptom":"cover generation failed on all configured credential pairs in the first pass","context":"synthetic end-proof nr29","stage":"image","action":"second_pass","action_source":"repair","job_id":"nr29-proof","allowed_actions":["second_pass"]}' \
  | REPAIR_CONSULT_MODE=shadow python3 ops/repair_consult_bridge.py
# Erwartung: JSON mit consultation_ref + memory_ref; der Beleg liegt in
# /opt/repair-memory/tenant-nhy/repair_memory.sqlite3 (Tabelle consultations,
# sources_json enthaelt die Cloudflare-Registry-Quellen aus Teil A).
```

## Rollback

Mounts je App in Coolify entfernen (Persistent Storage löschen) und/oder
`REPAIR_CONSULT_MODE=off` setzen; `nixpacks.toml` per Revert-PR entfernen
und neu deployen. Ohne Python/Modul meldet die Brücke wieder ehrlich
`consult_unavailable`; die Cover-Repair läuft dann exakt wie Stufe 1.
