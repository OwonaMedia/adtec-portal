import postgres from "postgres";

declare global {
  // eslint-disable-next-line no-var
  var __sql: ReturnType<typeof postgres> | undefined;
}

type PgExtra = {
  max?: number;
  idle_timeout?: number;
  connect_timeout?: number;
  onnotice?: () => void;
  ssl?: boolean | "require" | "allow" | "prefer" | "verify-full" | "verify-ca";
};

// sslmode=require aus der URL wird als TLS-Option weitergegeben. postgres.js setzt dabei
// rejectUnauthorized auf false, analog zu libpq. Der Port bleibt der aus der URL, auch 443.
export function postgresOptions(url: string, extra: PgExtra = {}): PgExtra {
  const options: PgExtra = { ...extra };
  let mode = "";
  try {
    mode = (new URL(url).searchParams.get("sslmode") ?? "").toLowerCase();
  } catch {
    mode = "";
  }
  if (mode === "require" || mode === "allow" || mode === "prefer" || mode === "verify-full" || mode === "verify-ca") {
    options.ssl = mode;
  } else if (mode === "disable") {
    options.ssl = false;
  }
  return options;
}

export function db() {
  if (!globalThis.__sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL ist nicht gesetzt.");
    globalThis.__sql = postgres(url, postgresOptions(url, { max: 3, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} }) as postgres.Options<{}>);
  }
  return globalThis.__sql;
}

// Beendet den in db() angelegten Pool und vergisst ihn, damit ein späterer
// Aufruf von db() einen frischen Pool anlegt. Nur für Tests gedacht: Die App
// hält den Pool für die Lebensdauer des Servers. Ohne closeDb() hält eine
// offene Verbindung die Node-Event-Loop am Leben und node --test beendet
// den Prozess nie (CI-Hänger seit PR #15).
export async function closeDb(): Promise<void> {
  const sql = globalThis.__sql;
  globalThis.__sql = undefined;
  if (sql) await sql.end();
}
