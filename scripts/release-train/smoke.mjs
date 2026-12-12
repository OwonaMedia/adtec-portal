// Release-Train: Smoke-Test je Mandant nach dem Deploy (docs/RELEASE-RUNNER.md).
//
// Pflicht: /health meldet status ok und die erwartete Schema-Version
// (App-Version wird protokolliert und – wenn ein Erwartungswert gesetzt ist und
// /health eine Version liefert – ebenfalls verglichen). Kernseiten /, /blog,
// /login muessen 200 liefern. Irgendein Rot = Smoke rot = Halt + Rollback
// (Entscheidung trifft runner.mjs, nicht dieses Modul).

export const SMOKE_PAGES = ["/", "/blog", "/login"];

export async function runSmoke(tenantCfg, { fetchImpl = fetch, expected = {} } = {}) {
  const checks = [];
  let health = null;
  try {
    const res = await fetchImpl(`${tenantCfg.healthBase}/health`);
    if (res.status !== 200) {
      checks.push({ name: "health", ok: false, detail: `HTTP ${res.status}` });
    } else {
      health = await res.json();
      const okStatus = health.status === "ok";
      checks.push({ name: "health-status", ok: okStatus, detail: `status=${health.status}` });
      if (expected.schema) {
        const schema = String(health.schema ?? "");
        checks.push({
          name: "health-schema",
          ok: schema === expected.schema || schema.startsWith(expected.schema),
          detail: `schema=${schema || "–"} erwartet=${expected.schema}`,
        });
      }
      if (expected.appVersion) {
        const app = health.app ?? health.version ?? null;
        checks.push({
          name: "health-app",
          ok: app === null || String(app) === String(expected.appVersion),
          detail: `app=${app ?? "nicht gemeldet"} erwartet=${expected.appVersion}`,
        });
      }
    }
  } catch (e) {
    checks.push({ name: "health", ok: false, detail: `nicht erreichbar: ${e.message}` });
  }
  for (const page of SMOKE_PAGES) {
    try {
      const res = await fetchImpl(`${tenantCfg.healthBase}${page}`);
      checks.push({ name: `page:${page}`, ok: res.status === 200, detail: `HTTP ${res.status}` });
    } catch (e) {
      checks.push({ name: `page:${page}`, ok: false, detail: `nicht erreichbar: ${e.message}` });
    }
  }
  return { ok: checks.every((c) => c.ok), checks, health };
}
