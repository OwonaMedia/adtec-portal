// Nr. 29 Teil B: Container-Zugang der C3-Bruecke zum geteilten
// Repair-Modul. Bewacht die Repo-Seite des Zugangs:
// - nixpacks.toml muss die Python-3-Laufzeit fuer das App-Image liefern
//   (ohne python3 endet jede Konsultation im Container ehrlich mit
//   consult_unavailable, wie bis 22.12.2026 belegt).
// - Die Bruecke ops/repair_consult_bridge.py muss im Image liegen
//   (der TS-Runner startet sie relativ zum Arbeitsverzeichnis /app).
// Der Modul-Mount selbst ist Coolify-Konfiguration (Persistent Storage),
// siehe ops/REPAIR_CONSULT_CONTAINER.md – hier nicht pruefbar.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("nixpacks.toml liefert python3 in der Setup-Phase", () => {
  const toml = readFileSync(path.join(ROOT, "nixpacks.toml"), "utf8");
  assert.match(toml, /\[phases\.setup\]/);
  const setup = toml.split("[phases.setup]")[1] ?? "";
  assert.match(setup, /nixPkgs\s*=\s*\[[^\]]*"python3"[^\]]*\]/);
  // Die nixPkgs-Liste ersetzt die Provider-Liste der Setup-Phase:
  // Ohne Node-Eintrag scheitert der Build ("npm: command not found",
  // Demo-Build 22.12.2026). Node 22 muss deshalb ausdruecklich mit drinstehen.
  assert.match(setup, /nixPkgs\s*=\s*\[[^\]]*"nodejs_22"[^\]]*\]/);
});

test("Bruecke liegt im Repo unter ops/", () => {
  assert.ok(existsSync(path.join(ROOT, "ops", "repair_consult_bridge.py")));
});
