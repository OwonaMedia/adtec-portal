// Release-Train: Deploy-Schnittstelle zu Coolify (docs/RELEASE-RUNNER.md).
//
// Der Runner spricht Coolify ueber den Deploy-Webhook der jeweiligen
// Mandanten-App an (eine App je Mandant, eigener Webhook je App). URL und Token
// kommen NUR aus Umgebungsvariablen (Namen in config.mjs, Werte stehen auf dem
// Server in einer root-only Env-Datei) – nie aus dem Repo, nie ins Log.
//
// Aufruf (Zielbild, an unserem System bei der Aktivierung zu verifizieren):
//   POST <COOLIFY_WEBHOOK_URL>            (Coolify: App -> Webhooks / Deploy-Key-URL)
//   Header: Authorization: Bearer <TOKEN> (falls in Coolify ein Token gesetzt ist)
//   Body (JSON): { "commit": "<ziel-commit>", "tenant": "<id>", "rollback": false }
//
// Rollback = derselbe Aufruf mit dem vorigen Commit + "rollback": true.
// ACHTUNG (offen, bei Aktivierung pruefen): Ob der Coolify-Webhook einen
// Commit pinnt oder immer den Branch-Stand baut, ist versionsabhaengig –
// geprueft wird das in Teil 3 gegen unsere Coolify-Instanz (docs/RELEASE-RUNNER.md §6).

export function createCoolifyDeployer({ env = process.env, fetchImpl = fetch, dryRun = true } = {}) {
  async function deploy(tenantCfg, commit, { rollback = false } = {}) {
    const action = rollback ? "rollback" : "deploy";
    if (dryRun) {
      return { ok: true, dryRun: true, action, tenant: tenantCfg.id, commit };
    }
    const url = env[tenantCfg.webhookEnv];
    if (!url) {
      return { ok: false, action, tenant: tenantCfg.id, commit, error: `Env ${tenantCfg.webhookEnv} nicht gesetzt – kein Deploy moeglich.` };
    }
    const headers = { "content-type": "application/json" };
    const token = env[tenantCfg.tokenEnv];
    if (token) headers.authorization = `Bearer ${token}`;
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ commit, tenant: tenantCfg.id, rollback }),
      });
      if (res.status >= 200 && res.status < 300) return { ok: true, action, tenant: tenantCfg.id, commit };
      return { ok: false, action, tenant: tenantCfg.id, commit, error: `Coolify-Webhook HTTP ${res.status}` };
    } catch (e) {
      return { ok: false, action, tenant: tenantCfg.id, commit, error: `Coolify-Webhook nicht erreichbar: ${e.message}` };
    }
  }
  return {
    deploy: (tenantCfg, commit) => deploy(tenantCfg, commit),
    rollback: (tenantCfg, prevCommit) => deploy(tenantCfg, prevCommit, { rollback: true }),
  };
}
