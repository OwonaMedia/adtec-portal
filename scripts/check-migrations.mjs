#!/usr/bin/env node
// Migrations-Linter: Expand-only-Regel fuer NEUE/GEAENDERTE Migrationen (docs/ROLLING-RELEASE.md).
//
// Ein Release darf das Schema nur ERWEITERN (expand). Zerstoerende Schritte (contract)
// gehoeren in ein eigenes, spaeteres Release (fruehestens das uebernaechste), weil der
// Rollback eines Rings das Schema nie zurueckdreht – alter Code muss auf dem neuen
// Schema weiterlaufen.
//
// Verboten in neuen Migrationen:
//   - DROP TABLE / DROP COLUMN (auch ALTER TABLE ... DROP ...)
//   - RENAME (Tabelle oder Spalte)
//   - NOT NULL ohne DEFAULT beim Hinzufuegen einer Spalte (ADD COLUMN ... NOT NULL)
//   - SET NOT NULL an einer bestehenden Spalte (Verschaerfung)
//
// Aufruf: node scripts/check-migrations.mjs [datei ...]
//         Ohne Argumente: Dateiliste zeilenweise von stdin.
//         Es werden nur Dateien unter migrations/ geprueft, andere ignoriert.
// Exit 1 bei Verstoßen, sonst 0.
import { readFileSync, existsSync } from "node:fs";

const RULES = [
  {
    id: "drop-table",
    re: /\bDROP\s+TABLE\b/i,
    msg: "DROP TABLE ist ein Contract-Schritt und in einem Expand-Release verboten. Tabelle in diesem Release nur stilllegen (nicht mehr beschreiben), Loeschung fruehestens im uebernaechsten Release als eigene Contract-Migration.",
  },
  {
    id: "drop-column",
    re: /\bDROP\s+COLUMN\b|\bALTER\s+TABLE\b[^;]*?\bDROP\b/i,
    msg: "DROP COLUMN ist ein Contract-Schritt und in einem Expand-Release verboten. Spalte in diesem Release nur stilllegen, Loeschung fruehestens im uebernaechsten Release als eigene Contract-Migration.",
  },
  {
    id: "rename",
    re: /\bRENAME\s+(TO|COLUMN)\b|\bALTER\s+TABLE\b[^;]*?\bRENAME\b/i,
    msg: "RENAME bricht den alten Code (er kennt nur den alten Namen). Stattdessen: neue Spalte/Tabelle anlegen (expand), Daten kopieren, alten Namen in einem spaeteren Contract-Release entfernen.",
  },
  {
    id: "set-not-null",
    re: /\bSET\s+NOT\s+NULL\b/i,
    msg: "SET NOT NULL verschaerft eine bestehende Spalte – alter Code, der NULL schreibt, wuerde brechen. Erst Backfill + Default in diesem Release, Verschaerfung fruehestens im uebernaechsten Release.",
  },
];

export function lintSql(sql, file) {
  const errors = [];
  // Kommentare und String-Literale entfernen, damit Beispiele in Kommentaren nicht anschlagen.
  const clean = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''");
  const statements = clean.split(";").map((s) => s.trim()).filter(Boolean);
  for (const stmt of statements) {
    if (/^\s*CREATE\s+TABLE\b/i.test(stmt)) continue; // neue Tabelle: NOT NULL dort ist expand
    for (const rule of RULES) {
      if (rule.re.test(stmt)) {
        errors.push({ file, rule: rule.id, msg: rule.msg, stmt: stmt.replace(/\s+/g, " ").slice(0, 120) });
      }
    }
    // ADD COLUMN ... NOT NULL ohne DEFAULT in derselben Spaltendefinition
    const addCols = stmt.match(/\bADD\s+COLUMN\b[^,;]*/gi) || [];
    for (const seg of addCols) {
      if (/\bNOT\s+NULL\b/i.test(seg) && !/\bDEFAULT\b/i.test(seg)) {
        errors.push({
          file,
          rule: "not-null-ohne-default",
          msg: "ADD COLUMN ... NOT NULL ohne DEFAULT schlaegt auf jeder nicht-leeren Tabelle fehl und bricht alte Inserts. Spalte erst nullable oder mit DEFAULT anlegen, Backfill, Verschaerfung spaeter (contract).",
          stmt: seg.replace(/\s+/g, " ").slice(0, 120),
        });
      }
    }
  }
  return errors;
}

function main() {
  let files = process.argv.slice(2).filter((a) => a !== "--");
  if (files.length === 0) {
    files = readFileSync(0, "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
  }
  const migrations = files.filter((f) => /^migrations\/.*\.sql$/.test(f));
  if (migrations.length === 0) {
    console.log("Keine neuen Migrationen im Diff – Linter ok.");
    return;
  }
  let all = [];
  for (const f of migrations) {
    if (!existsSync(f)) {
      console.error(`::warning::Migration ${f} im Diff, aber nicht im Checkout gefunden – uebersprungen.`);
      continue;
    }
    all = all.concat(lintSql(readFileSync(f, "utf8"), f));
  }
  if (all.length > 0) {
    for (const e of all) {
      console.error(`::error file=${e.file}::[${e.rule}] ${e.msg}\n  Ausloeser: ${e.stmt}…`);
    }
    console.error(`\nMigrations-Linter: ${all.length} Verstoss/Verstoesse gegen die Expand-only-Regel (docs/ROLLING-RELEASE.md).`);
    process.exit(1);
  }
  console.log(`Migrations-Linter ok: ${migrations.length} Migration(en) expand-only.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
