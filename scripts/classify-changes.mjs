#!/usr/bin/env node
// Klassifizierung eines PR-Diffs fuer den Release Train (docs/ROLLING-RELEASE.md).
//
// Regel (reine Funktion der geaenderten Dateien, Klassifizierung nach PFAD, nie nach Absicht):
//   nur tenants/<id>/**            -> tenant-only:<id>
//   nur tenants/**, mehrere        -> tenant-multi
//   nur geteilte Pfade             -> shared
//   geteilt + tenants gemischt     -> mixed (BLOCKIERT, ausser Label "mixed-approved" – nur Firmin)
//   migrations/** enthalten        -> zusaetzlich Klasse shared+expand (Migrations-Linter laeuft)
//   .github/**, Lockfiles, Root-Config -> platform (eskalierend, menschliches Gate)
//
// Aufruf:  node scripts/classify-changes.mjs <datei> [datei...]
//          oder Dateiliste zeilenweise auf stdin.
// Labels des PR kommen ueber die Umgebungsvariable PR_LABELS (kommagetrennt) –
// gesetzt vom Workflow .github/workflows/classify.yml.
// Schreibt bei gesetztem GITHUB_OUTPUT: class, tenants, has_shared, has_migrations,
// has_platform, blocked. Exit 1 nur bei blockiertem "mixed" oder leerer Dateiliste.
import { appendFileSync, readFileSync } from "node:fs";

const SHARED = [
  /^(app|lib|components|scripts|workers|public|tests)\//,
  /^middleware\.ts$/,
  /^next\.config\.mjs$/,
  /^tsconfig\.json$/,
];
const PLATFORM = [
  /^\.github\//,
  /^package(-lock)?\.json$/,
  /^Dockerfile/,
  /^vercel\.json$/,
  /^\.env\.example$/,
  /^next\.config\.mjs$/,
  /^tsconfig\.json$/,
];
// Doku/Meta zaehlt nicht als Klassen-Signal (ein reiner Doku-PR hat Klasse "none").
const META = [/^docs\//, /\.md$/, /^LICENSE/];

export function classify(files, labels = []) {
  const tenants = new Set();
  let hasShared = false;
  let hasMigrations = false;
  let hasPlatform = false;

  for (const f of files) {
    const tenantMatch = f.match(/^tenants\/([^/]+)\//);
    if (tenantMatch) {
      tenants.add(tenantMatch[1]);
      continue;
    }
    if (/^migrations\//.test(f)) {
      hasMigrations = true;
      hasShared = true; // Migrationen gelten immer fuer alle Mandanten.
      continue;
    }
    if (PLATFORM.some((re) => re.test(f))) hasPlatform = true;
    if (SHARED.some((re) => re.test(f))) hasShared = true;
  }

  const tenantList = [...tenants].sort();
  const mixedApproved = labels.includes("mixed-approved");
  let cls;
  let blocked = false;

  if (hasPlatform) {
    cls = "platform";
  } else if (hasShared && tenantList.length > 0) {
    if (mixedApproved) {
      cls = "mixed-approved";
    } else {
      cls = "mixed";
      blocked = true;
    }
  } else if (hasShared) {
    cls = hasMigrations ? "shared+expand" : "shared";
  } else if (tenantList.length === 1) {
    cls = `tenant-only:${tenantList[0]}`;
  } else if (tenantList.length > 1) {
    cls = "tenant-multi";
  } else {
    cls = "none";
  }
  if (hasPlatform && hasMigrations) cls = "platform+expand";

  return { class: cls, tenants: tenantList, hasShared, hasMigrations, hasPlatform, blocked };
}

function main() {
  let files = process.argv.slice(2).filter((a) => a !== "--");
  if (files.length === 0) {
    const stdin = readFileSync(0, "utf8");
    files = stdin.split("\n").map((s) => s.trim()).filter(Boolean);
  }
  files = files.filter((f) => !META.some((re) => re.test(f)) || /^migrations\//.test(f));
  if (files.length === 0) {
    console.log("Keine klassifizierbaren Dateien (nur Doku/Meta) – Klasse: none");
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, "class=none\ntenants=\nhas_shared=false\nhas_migrations=false\nhas_platform=false\nblocked=false\n");
    }
    return;
  }
  const labels = (process.env.PR_LABELS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const r = classify(files, labels);
  console.log(`Klasse: ${r.class}`);
  console.log(`Mandanten aus tenants/: ${r.tenants.join(", ") || "–"}`);
  console.log(`geteilt: ${r.hasShared} · Migrationen: ${r.hasMigrations} · Plattform: ${r.hasPlatform}`);
  if (r.blocked) {
    console.error(
      "\n::error::MIXED-PR BLOCKIERT: Dieser PR mischt geteilten Code (app/, lib/, components/, scripts/, Migrationen …) " +
        "mit Mandanten-Dateien (tenants/<id>/). Bitte in zwei PRs teilen: erst den geteilten Teil (Klasse shared, rollt ueber alle Ringe), " +
        "dann den Mandanten-Teil (Klasse tenant-only). Ausnahme nur mit dem Label \"mixed-approved\" – das vergibt ausschliesslich Firmin. " +
        "Regelwerk: docs/ROLLING-RELEASE.md"
    );
  }
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `class=${r.class}\ntenants=${r.tenants.join(",")}\nhas_shared=${r.hasShared}\nhas_migrations=${r.hasMigrations}\nhas_platform=${r.hasPlatform}\nblocked=${r.blocked}\n`
    );
  }
  if (r.blocked) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
