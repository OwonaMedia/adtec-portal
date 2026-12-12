#!/usr/bin/env node
// Release-Train: CLI (Bedienung: docs/RELEASE-RUNNER.md).
//
// Beispiele:
//   Trockenlauf (Standard – deployt NICHTS):
//     node scripts/release-train/cli.mjs --target <neuer-main-commit> \
//       --from <alter-commit> --to <neuer-commit> \
//       --current demo=<sha>,adtec=<sha>,nhy=<sha>
//   Live (nur auf dem Server, nur mit Firmins Go):
//     ... --live
//   Fortsetzen / Halt aufheben:
//     ... --usage-cycles 1        (echte Nutzungszyklen seit Ring 1 melden)
//     ... --resume                (angehaltenes Release von Hand wieder anstossen)
//
// Exit-Codes: 0 = ok / wartet / Trockenlauf ok · 2 = angehalten oder abgebrochen · 3 = Lock belegt.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { loadConfig } from "./config.mjs";
import { createCoolifyDeployer } from "./coolify.mjs";
import { runSmoke } from "./smoke.mjs";
import { acquireLock, createFileStore } from "./state.mjs";
import { runRelease } from "./runner.mjs";

function parseArgs(argv) {
  const args = { dryRun: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--live") args.dryRun = false;
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--resume") args.resume = true;
    else if (a === "--target") args.target = next();
    else if (a === "--from") args.from = next();
    else if (a === "--to") args.to = next();
    else if (a === "--files") args.files = next();
    else if (a === "--current") args.current = next();
    else if (a === "--labels") args.labels = next();
    else if (a === "--config") args.config = next();
    else if (a === "--state") args.state = next();
    else if (a === "--usage-cycles") args.usageCycles = Number(next());
    else if (a === "--expected-schema") args.expectedSchema = next();
    else if (a === "--expected-app") args.expectedApp = next();
    else if (a === "--help" || a === "-h") args.help = true;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.target) {
  console.log("Pflicht: --target <neuer-main-commit>. Weitere Optionen: docs/RELEASE-RUNNER.md");
  process.exit(args.help ? 0 : 2);
}

const cfg = loadConfig(args.config && existsSync(args.config) ? JSON.parse(readFileSync(args.config, "utf8")) : null);
const statePath = args.state || process.env.RT_STATE_FILE || "release-train-state.json";
const store = createFileStore(statePath);

let releaseLock;
try {
  releaseLock = acquireLock(statePath);
} catch (e) {
  if (e.code === "RT_LOCKED") { console.error(e.message); process.exit(3); }
  throw e;
}

try {
  // Diff alter -> neuer Stand (Dateiliste) – im Server-Checkout per git, sonst aus Datei.
  let files = [];
  if (args.files) {
    files = readFileSync(args.files, "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
  } else if (args.from && args.to) {
    const r = spawnSync("git", ["diff", "--name-only", `${args.from}..${args.to}`], { encoding: "utf8" });
    if (r.status !== 0) { console.error("git diff fehlgeschlagen:", r.stderr || r.stdout); process.exit(2); }
    files = r.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
  } else if (!store.load()) {
    console.error("Erster Lauf braucht --files <datei> oder --from <alt> --to <neu>.");
    process.exit(2);
  }

  const currents = {};
  for (const pair of (args.current || "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const [tenant, sha] = pair.split("=");
    if (tenant && sha) currents[tenant] = sha;
  }

  const deployer = createCoolifyDeployer({ dryRun: args.dryRun });
  const deps = {
    deployer,
    smoke: (tenantCfg, o) => (args.dryRun
      ? Promise.resolve({ ok: true, checks: [{ name: "trockenlauf", ok: true, detail: "Smoke im Trockenlauf nicht ausgefuehrt" }], health: null })
      : runSmoke(tenantCfg, o)),
    // Live-Migration = der bestehende bewusste Release-Schritt (Backup-Nachweis inklusive).
    // TENANT_ID + DATABASE_URL kommen auf dem Server aus der Mandanten-Env (systemd), nie aus dem Repo.
    migrate: (tenantCfg) => {
      if (args.dryRun) return Promise.resolve({ ok: true, dryRun: true });
      const r = spawnSync("npm", ["run", "release:migrate"], {
        encoding: "utf8",
        env: { ...process.env, TENANT_ID: tenantCfg.id },
      });
      return Promise.resolve(r.status === 0 ? { ok: true } : { ok: false, error: (r.stderr || r.stdout || "release:migrate Exit " + r.status).slice(0, 300) });
    },
    readFile: (f) => readFileSync(f, "utf8"),
    store,
    log: (line) => console.log(line),
  };

  const { state, summary } = await runRelease({
    target: args.target,
    currents,
    files,
    labels: (args.labels || "").split(",").map((s) => s.trim()).filter(Boolean),
    cfg,
    deps,
    dryRun: args.dryRun,
    resume: Boolean(args.resume),
    usageCycles: Number.isFinite(args.usageCycles) ? args.usageCycles : null,
    expected: { schema: args.expectedSchema || null, appVersion: args.expectedApp || null },
  });

  console.log("\n" + summary);
  console.log(`Protokoll (JSON): ${statePath}`);
  process.exit(state.release.status === "halted" || state.release.status === "aborted" ? 2 : 0);
} finally {
  releaseLock();
}
