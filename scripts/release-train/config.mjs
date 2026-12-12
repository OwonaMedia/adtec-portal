// Release-Train: Konfiguration (docs/RELEASE-RUNNER.md, Regelwerk docs/ROLLING-RELEASE.md).
//
// KEINE Secrets in dieser Datei und keine im Repo: Der Runner liest Webhook-URLs
// und Tokens ausschliesslich aus Umgebungsvariablen, deren NAMEN hier stehen.
// Auf dem Server stehen die Werte in einer root-only Env-Datei (systemd EnvironmentFile).

export const RING_ORDER = ["demo", "adtec", "nhy"];

export const TENANTS = {
  demo: {
    id: "demo",
    ring: 0,
    // Interne Coolify-Hosts (nur Tailnet/intern erreichbar) – Smoke laeuft auf dem Server.
    healthBase: "http://demo.coolify.local",
    webhookEnv: "RT_DEMO_COOLIFY_WEBHOOK_URL",
    tokenEnv: "RT_DEMO_COOLIFY_TOKEN",
  },
  adtec: {
    id: "adtec",
    ring: 1,
    healthBase: "http://adtec.coolify.local",
    webhookEnv: "RT_ADTEC_COOLIFY_WEBHOOK_URL",
    tokenEnv: "RT_ADTEC_COOLIFY_TOKEN",
  },
  nhy: {
    id: "nhy",
    ring: 2,
    healthBase: "http://nhy.coolify.local",
    webhookEnv: "RT_NHY_COOLIFY_WEBHOOK_URL",
    tokenEnv: "RT_NHY_COOLIFY_TOKEN",
  },
};

// Backzeiten (Gate-Logik in runner.mjs):
// - Ring 1 -> Ring 2: >= ring1WorkingHours Arbeitsstunden UND >= ring1UsageCycles echte Nutzungszyklen.
// - Nach dem letzten Ring-2-Deploy gilt das Release erst nach finalDelayHours als "fertig".
export const BAKE = {
  ring1WorkingHours: 4,
  ring1UsageCycles: 1,
  finalDelayHours: 24,
  workdayStartHour: 8, // Arbeitsstunden = Mo–Fr, 08:00–18:00 Europe/Berlin
  workdayEndHour: 18,
  timezone: "Europe/Berlin",
};

export function loadConfig(json = null) {
  const cfg = {
    tenants: structuredClone(TENANTS),
    bake: { ...BAKE },
    ringOrder: [...RING_ORDER],
  };
  if (json) {
    if (json.bake) Object.assign(cfg.bake, json.bake);
    if (json.tenants) {
      for (const [id, t] of Object.entries(json.tenants)) {
        if (cfg.tenants[id]) Object.assign(cfg.tenants[id], t);
      }
    }
    if (Array.isArray(json.ringOrder)) cfg.ringOrder = json.ringOrder;
  }
  return cfg;
}

const dtfCache = new Map();
function berlinParts(ms, bake) {
  let dtf = dtfCache.get(bake.timezone);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat("en-GB", {
      timeZone: bake.timezone,
      weekday: "short",
      hour: "numeric",
      hourCycle: "h23",
    });
    dtfCache.set(bake.timezone, dtf);
  }
  const parts = Object.fromEntries(dtf.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { weekday: parts.weekday, hour: Number(parts.hour) };
}

// Arbeitsminuten zwischen zwei Zeitpunkten (Schritte zu 15 Min, Mo–Fr 08–18 Uhr Berlin).
export function workingMinutesBetween(fromMs, toMs, bake = BAKE) {
  if (toMs <= fromMs) return 0;
  const STEP = 15 * 60 * 1000;
  let minutes = 0;
  for (let t = fromMs; t < toMs; t += STEP) {
    const { weekday, hour } = berlinParts(t, bake);
    if (weekday === "Sat" || weekday === "Sun") continue;
    if (hour >= bake.workdayStartHour && hour < bake.workdayEndHour) minutes += 15;
  }
  return minutes;
}
