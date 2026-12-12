// Release-Train Runner: Tests mit Mocks (kein echtes Coolify, kein echtes HTTP).
// Laeuft in der normalen Testsuite (tests/*.test.mjs) mit.
import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig, workingMinutesBetween } from "../scripts/release-train/config.mjs";
import { createCoolifyDeployer } from "../scripts/release-train/coolify.mjs";
import { planRoute, runRelease } from "../scripts/release-train/runner.mjs";
import { classify } from "../scripts/classify-changes.mjs";

const cfg = loadConfig();
const MON_0900_BERLIN = Date.UTC(2026, 11, 14, 8, 0); // Montag 09:00 Europe/Berlin
const CURRENTS = { demo: "old-demo", adtec: "old-adtec", nhy: "old-nhy" };

function makeDeps({ smokeFailFor = null, nowRef, sqlByFile = {} } = {}) {
  const calls = { deploy: [], rollback: [], migrate: [], smoke: [] };
  let saved = null;
  const deps = {
    deployer: {
      deploy: async (tenantCfg, commit) => { calls.deploy.push([tenantCfg.id, commit]); return { ok: true, tenant: tenantCfg.id, commit }; },
      rollback: async (tenantCfg, prev) => { calls.rollback.push([tenantCfg.id, prev]); return { ok: true, tenant: tenantCfg.id, commit: prev }; },
    },
    smoke: async (tenantCfg) => {
      calls.smoke.push(tenantCfg.id);
      const fail = smokeFailFor === tenantCfg.id;
      return { ok: !fail, checks: [{ name: "health-status", ok: !fail, detail: fail ? "status=error" : "status=ok" }], health: { status: fail ? "error" : "ok" } };
    },
    migrate: async (tenantCfg) => { calls.migrate.push(tenantCfg.id); return { ok: true }; },
    readFile: (f) => {
      if (f in sqlByFile) return sqlByFile[f];
      throw new Error("not found: " + f);
    },
    store: {
      load: () => (saved ? JSON.parse(JSON.stringify(saved)) : null),
      save: (s) => { saved = JSON.parse(JSON.stringify(s)); },
    },
    now: () => nowRef.t,
    log: () => {},
  };
  return { deps, calls, getSaved: () => saved };
}

test("workingMinutesBetween: Wochenende zaehlt nicht", () => {
  const fri1700 = Date.UTC(2026, 11, 11, 16, 0); // Freitag 17:00 Berlin
  const mon0900 = Date.UTC(2026, 11, 14, 8, 0); // Montag 09:00 Berlin
  // Fr 17–18 = 60 + Mo 08–09 = 60
  assert.equal(workingMinutesBetween(fri1700, mon0900, cfg.bake), 120);
});

test("planRoute: tenant-only geht nur an diesen Mandanten, shared ueber alle Ringe, mixed blockiert", () => {
  const t = planRoute(classify(["tenants/adtec/public/index.html"]), cfg);
  assert.deepEqual(t.steps.map((s) => s.tenant), ["adtec"]);
  const s = planRoute(classify(["lib/blog-read.ts"]), cfg);
  assert.deepEqual(s.steps.map((x) => x.tenant), ["demo", "adtec", "nhy"]);
  const m = planRoute(classify(["lib/x.ts", "tenants/adtec/public/index.html"]), cfg);
  assert.equal(m.action, "abort");
});

test("tenant-only: nur ADTEC wird deployt, Demo/NHY bleiben unberuehrt", async () => {
  const nowRef = { t: MON_0900_BERLIN };
  const { deps, calls } = makeDeps({ nowRef });
  const { state } = await runRelease({
    target: "newsha1", currents: CURRENTS, files: ["tenants/adtec/public/index.html"], cfg, deps, dryRun: true,
  });
  assert.deepEqual(calls.deploy, [["adtec", "newsha1"]]);
  assert.equal(state.release.status, "done");
  assert.equal(state.release.class, "tenant-only:adtec");
});

test("shared: Ringe in Reihenfolge, Ring 2 erst nach Backzeit + Nutzungszyklus, dann 24 h bis fertig", async () => {
  const nowRef = { t: MON_0900_BERLIN };
  const { deps, calls } = makeDeps({ nowRef });
  const opts = { target: "newsha2", currents: CURRENTS, files: ["lib/blog-read.ts"], cfg, deps, dryRun: false };

  const r1 = await runRelease(opts);
  assert.deepEqual(calls.deploy.map((c) => c[0]), ["demo", "adtec"]); // NHY noch nicht
  assert.equal(r1.state.release.status, "waiting");

  nowRef.t = Date.UTC(2026, 11, 14, 12, 0); // Montag 13:00 Berlin = 4 Arbeitsstunden nach 09:00
  const r2 = await runRelease({ ...opts, usageCycles: 1 });
  assert.deepEqual(calls.deploy.map((c) => c[0]), ["demo", "adtec", "nhy"]);
  assert.equal(r2.state.release.status, "waiting"); // 24-h-Beobachtung Ring 2 laeuft

  nowRef.t += 25 * 3600 * 1000;
  const r3 = await runRelease({ ...opts, usageCycles: 1 });
  assert.equal(r3.state.release.status, "done");
  assert.equal(calls.deploy.length, 3); // nichts doppelt deployt (Zustands-Fortsetzung)
});

test("mixed: Abbruch vor jedem Deploy", async () => {
  const nowRef = { t: MON_0900_BERLIN };
  const { deps, calls } = makeDeps({ nowRef });
  const { state } = await runRelease({
    target: "newsha3", currents: CURRENTS, files: ["lib/x.ts", "tenants/nhy/public/index.html"], cfg, deps,
  });
  assert.equal(state.release.status, "aborted");
  assert.equal(calls.deploy.length, 0);
});

test("Migrationen: Linter rot (DROP COLUMN) bricht ab; gueltiges Expand laeuft mit migrate vor Deploy", async () => {
  const nowRef = { t: MON_0900_BERLIN };
  const bad = makeDeps({ nowRef, sqlByFile: { "migrations/0029_bad.sql": "ALTER TABLE posts DROP COLUMN alt;" } });
  const rBad = await runRelease({
    target: "newsha4", currents: CURRENTS, files: ["migrations/0029_bad.sql"], cfg, deps: bad.deps,
  });
  assert.equal(rBad.state.release.status, "aborted");
  assert.equal(bad.calls.deploy.length, 0);

  const good = makeDeps({ nowRef, sqlByFile: { "migrations/0029_ok.sql": "ALTER TABLE posts ADD COLUMN neu text;" } });
  const rGood = await runRelease({
    target: "newsha5", currents: CURRENTS, files: ["migrations/0029_ok.sql"], cfg, deps: good.deps, dryRun: true,
  });
  assert.equal(rGood.state.release.class, "shared+expand");
  assert.deepEqual(good.calls.migrate, ["demo", "adtec"]); // je Mandant vor seinem Deploy; NHY wartet auf Backzeit
  assert.deepEqual(good.calls.deploy.map((c) => c[0]), ["demo", "adtec"]);
});

test("Smoke rot auf Ring 1: Halt + Rollback auf vorigen Commit, Ring 2 nie, Wiederanlauf nur mit resume", async () => {
  const nowRef = { t: MON_0900_BERLIN };
  let failAdtec = true;
  const { deps, calls } = makeDeps({ nowRef });
  deps.smoke = async (tenantCfg) => {
    calls.smoke.push(tenantCfg.id);
    const fail = failAdtec && tenantCfg.id === "adtec";
    return { ok: !fail, checks: [{ name: "health-status", ok: !fail, detail: fail ? "status=error" : "status=ok" }], health: null };
  };
  const opts = { target: "newsha6", currents: CURRENTS, files: ["app/page.tsx"], cfg, deps, dryRun: false };

  const r1 = await runRelease(opts);
  assert.equal(r1.state.release.status, "halted");
  assert.deepEqual(calls.rollback, [["adtec", "old-adtec"]]);
  assert.ok(!calls.deploy.some((c) => c[0] === "nhy"));

  const r2 = await runRelease(opts); // ohne resume: bleibt angehalten, kein neuer Deploy
  assert.equal(r2.state.release.status, "halted");
  assert.equal(calls.deploy.filter((c) => c[0] === "adtec").length, 1);

  failAdtec = false;
  const r3 = await runRelease({ ...opts, resume: true });
  assert.deepEqual(calls.deploy.map((c) => c[0]), ["demo", "adtec", "adtec"]); // Demo nicht doppelt
  assert.equal(r3.state.release.status, "waiting"); // weiter in die Backzeit
});

test("Coolify-Deployer: Trockenlauf deployt nie echt, Live ohne Webhook-Env meldet Fehler statt zu raten", async () => {
  const tenantCfg = cfg.tenants.adtec;
  const dry = createCoolifyDeployer({ dryRun: true, env: {}, fetchImpl: async () => { throw new Error("darf nicht aufgerufen werden"); } });
  const d = await dry.deploy(tenantCfg, "abc123");
  assert.equal(d.ok, true);
  assert.equal(d.dryRun, true);

  const live = createCoolifyDeployer({ dryRun: false, env: {}, fetchImpl: async () => ({ status: 200 }) });
  const l = await live.deploy(tenantCfg, "abc123");
  assert.equal(l.ok, false);
  assert.match(l.error, /RT_ADTEC_COOLIFY_WEBHOOK_URL/);
});
