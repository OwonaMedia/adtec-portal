// Release-Train: Runner-Kern (docs/RELEASE-RUNNER.md, Regelwerk docs/ROLLING-RELEASE.md).
//
// Ein Release = Ziel-Commit (neuer main-Stand) + je Mandant der aktuell laufende Commit.
// Der Runner klassifiziert den Diff (scripts/classify-changes.mjs), routet nach Klasse,
// deployt Ring fuer Ring (Coolify), prueft jeden Ring per Smoke und haelt bei Rot
// automatisch an (Rollback = Redeploy des vorigen Commits; das Schema rollt NIE zurueck).
// Backzeiten laufen ueber die Zustandsdatei: Der Runner beendet sich und wird
// spaeter (Timer) wieder aufgerufen – er setzt exakt am gespeicherten Stand fort.
//
// Standard ist Trockenlauf (dryRun): Deploys werden nur protokolliert.
// Live braucht ein ausdrueckliches dryRun=false aus der CLI (--live).
import { classify } from "../classify-changes.mjs";
import { lintSql } from "../check-migrations.mjs";
import { workingMinutesBetween } from "./config.mjs";

// Klasse -> Schrittfolge. Ein Schritt = ein Mandant auf einem Ring.
export function planRoute(classification, cfg) {
  if (classification.blocked || classification.class === "mixed") {
    return { action: "abort", reason: "mixed: geteilter Code + Mandanten-Dateien gemischt – in zwei PRs teilen oder mixed-approved (nur Firmin)." };
  }
  switch (classification.class) {
    case "none":
      return { action: "noop", reason: "Keine klassifizierbaren Dateien (nur Doku/Meta) – kein Deploy." };
    case "tenant-multi":
      return { action: "deploy", steps: classification.tenants.map((t) => ({ tenant: t, ring: cfg.tenants[t]?.ring ?? null, kind: "tenant" })) };
    default:
      if (classification.class.startsWith("tenant-only:")) {
        const t = classification.class.split(":")[1];
        return { action: "deploy", steps: [{ tenant: t, ring: cfg.tenants[t]?.ring ?? null, kind: "tenant" }] };
      }
      // shared, shared+expand, platform, platform+expand, mixed-approved -> volle Ringe
      return {
        action: "deploy",
        steps: cfg.ringOrder.map((t) => ({ tenant: t, ring: cfg.tenants[t].ring, kind: "ring" })),
      };
  }
}

function summaryLine(state) {
  const r = state.release;
  const parts = state.steps.map((s) => {
    const label = s.kind === "ring" ? `Ring ${s.ring} (${s.tenant})` : s.tenant;
    if (s.status === "done") return `${label} ok`;
    if (s.status === "halted") return `${label} FEHLER – angehalten, Rueckbau ${s.rollback?.ok ? "ok" : "offen"}`;
    return `${label} wartet`;
  });
  const tail = {
    done: "Release fertig.",
    halted: "Release angehalten – du musst etwas tun.",
    aborted: "Release abgebrochen – du musst etwas tun.",
    waiting: "Release laeuft noch (Backzeit) – du musst nichts tun.",
    running: "Release laeuft – du musst nichts tun.",
    noop: "Nichts zu deployen – du musst nichts tun.",
  }[r.status] || "";
  return `Release ${String(r.target).slice(0, 7)} (${r.class}): ${parts.join(", ")}. ${tail}`;
}

export async function runRelease(opts) {
  const {
    target,
    currents = {}, // tenant -> aktuell laufender Commit
    files = [],
    labels = [],
    cfg,
    deps, // { deployer, smoke, migrate, readFile, store, now, log }
    dryRun = true,
    resume = false,
    usageCycles = null, // echte Nutzungszyklen seit Ring-1-Deploy (vom Aufrufer erhoben)
    expected = {}, // { schema, appVersion } fuer den Smoke
  } = opts;
  const now = deps.now || (() => Date.now());
  const log = [];
  const say = (line) => { log.push(line); deps.log?.(line); };

  let state = deps.store.load();
  if (state && state.release.target !== target) state = null; // anderes Release -> neu anfangen
  if (state && state.release.status === "halted" && !resume) {
    say(`Release ${String(target).slice(0, 7)} ist angehalten (Grund: ${state.haltReason}). Wiederanlauf nur von Hand (--resume).`);
    return { state, log, summary: summaryLine(state) };
  }
  if (state && state.release.status === "halted" && resume) {
    // Halt zuruecksetzen: der fehlgeschlagene Schritt wird erneut versucht.
    const s = state.steps.find((x) => x.status === "halted");
    if (s) { s.status = "pending"; delete s.error; }
    state.release.status = "running";
    delete state.haltReason;
    say("Halt von Hand aufgehoben – fehlgeschlagener Schritt wird erneut versucht.");
  }

  if (!state) {
    const classification = classify(files, labels);
    // Migrations-Linter VOR jedem Deploy (Expand-only).
    let lintErrors = [];
    if (classification.hasMigrations) {
      for (const f of files.filter((x) => /^migrations\/.*\.sql$/.test(x))) {
        let sql;
        try {
          sql = deps.readFile(f);
        } catch {
          lintErrors.push({ file: f, rule: "nicht-lesbar", msg: `Migration ${f} im Diff, aber nicht lesbar – Abbruch zur Sicherheit.` });
          continue;
        }
        lintErrors = lintErrors.concat(lintSql(sql, f));
      }
    }
    const route = planRoute(classification, cfg);
    state = {
      version: 1,
      release: {
        target,
        class: classification.class,
        tenants: classification.tenants,
        hasMigrations: classification.hasMigrations,
        dryRun,
        status: "running",
        createdAt: now(),
      },
      steps: route.steps ? route.steps.map((s) => ({ ...s, prevCommit: currents[s.tenant] ?? null, status: "pending" })) : [],
      bake: { ring1DoneAt: null, usageCycles: 0, ring2DoneAt: null },
      routeReason: route.reason || null,
      log: [],
    };
    if (route.action === "abort" || lintErrors.length > 0) {
      state.release.status = "aborted";
      state.abortReason = lintErrors.length > 0 ? `Migrations-Linter rot: ${lintErrors.map((e) => `[${e.rule}] ${e.file}`).join("; ")}` : route.reason;
      say(`Abbruch vor jedem Deploy: ${state.abortReason}`);
      state.log = state.log.concat(log);
      deps.store.save(state);
      return { state, log, summary: summaryLine(state) };
    }
    if (route.action === "noop") {
      state.release.status = "noop";
      say(route.reason);
      state.log = state.log.concat(log);
      deps.store.save(state);
      return { state, log, summary: summaryLine(state) };
    }
    say(`Release ${String(target).slice(0, 7)} angelegt: Klasse ${classification.class}, Schritte: ${state.steps.map((s) => s.tenant).join(" -> ")}.`);
    deps.store.save(state);
  }

  if (usageCycles !== null && usageCycles > (state.bake.usageCycles || 0)) {
    state.bake.usageCycles = usageCycles;
  }

  const halt = (step, reason, extra = {}) => {
    step.status = "halted";
    Object.assign(step, extra);
    state.release.status = "halted";
    state.haltReason = reason;
    say(`HALT bei ${step.tenant}: ${reason}`);
  };

  for (const step of state.steps) {
    if (step.status === "done") continue;
    const tenantCfg = cfg.tenants[step.tenant];
    if (!tenantCfg) { halt(step, `Unbekannter Mandant ${step.tenant} in der Konfiguration.`); break; }

    // Backzeit-Gate: Ring 2 erst nach Ring-1-Backzeit (Arbeitsstunden + Nutzungszyklus).
    if (step.kind === "ring" && step.ring === 2) {
      const r1 = state.bake.ring1DoneAt;
      const worked = r1 ? workingMinutesBetween(r1, now(), cfg.bake) : 0;
      const cycles = state.bake.usageCycles || 0;
      if (!r1 || worked < cfg.bake.ring1WorkingHours * 60 || cycles < cfg.bake.ring1UsageCycles) {
        state.release.status = "waiting";
        say(`Ring 2 wartet auf Backzeit: ${worked}/${cfg.bake.ring1WorkingHours * 60} Arbeitsminuten, ${cycles}/${cfg.bake.ring1UsageCycles} Nutzungszyklen.`);
        break;
      }
    }

    // Migration vor dem Deploy dieses Mandanten (release:migrate prueft selbst den Backup-Nachweis).
    if (state.release.hasMigrations && !step.migrated) {
      const m = await deps.migrate(tenantCfg);
      if (!m.ok) { halt(step, `Migration fehlgeschlagen: ${m.error || "unbekannt"} – kein Deploy.`); break; }
      step.migrated = true;
      say(`Migration fuer ${step.tenant} ok (Backup-Nachweis durch release:migrate geprueft).`);
      deps.store.save(state);
    }

    const d = await deps.deployer.deploy(tenantCfg, target);
    step.deploy = d;
    if (!d.ok) {
      const rb = await deps.deployer.rollback(tenantCfg, step.prevCommit);
      halt(step, `Deploy fehlgeschlagen: ${d.error || "unbekannt"}`, { rollback: rb });
      break;
    }
    say(`${step.kind === "ring" ? `Ring ${step.ring}` : "Mandant"} ${step.tenant}: Deploy auf ${String(target).slice(0, 7)} ausgeloest${dryRun ? " (Trockenlauf)" : ""}.`);

    const smoke = await deps.smoke(tenantCfg, { expected });
    step.smoke = smoke;
    if (!smoke.ok) {
      const rb = await deps.deployer.rollback(tenantCfg, step.prevCommit);
      halt(step, `Smoke rot: ${smoke.checks.filter((c) => !c.ok).map((c) => `${c.name} (${c.detail})`).join("; ")}`, { rollback: rb });
      break;
    }
    step.status = "done";
    step.doneAt = now();
    if (step.kind === "ring" && step.ring === 1) state.bake.ring1DoneAt = step.doneAt;
    if (step.kind === "ring" && step.ring === 2) state.bake.ring2DoneAt = step.doneAt;
    say(`${step.tenant}: Smoke gruen.`);
    deps.store.save(state);
  }

  if (state.release.status !== "halted" && state.release.status !== "aborted") {
    if (state.steps.every((s) => s.status === "done")) {
      const r2 = state.bake.ring2DoneAt;
      if (r2 && now() < r2 + cfg.bake.finalDelayHours * 3600 * 1000) {
        state.release.status = "waiting";
        say(`Alle Ringe durch – Release gilt nach ${cfg.bake.finalDelayHours} h Beobachtung (Ring 2) als fertig.`);
      } else {
        state.release.status = "done";
      }
    } else if (state.release.status !== "waiting") {
      state.release.status = "running";
    }
  }
  state.log = (state.log || []).concat(log);
  state.updatedAt = now();
  deps.store.save(state);
  return { state, log, summary: summaryLine(state) };
}
