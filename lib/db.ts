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

// connect_timeout 5 s statt bisher 10 s: Ein stockender Verbindungsaufbau
// zur Tenant-DB (CONNECT_TIMEOUT, Beleg vom 11.12. im Server-Log) soll
// schnell scheitern, damit die Seite die Fehlermeldung zeigt, statt dass
// das Lade-Skeleton stehen bleibt. Ein kurzer Verbindungsfehler bekommt
// über withDbRetry genau einen zweiten Versuch.
const CONNECT_TIMEOUT_SECONDS = 5;

export function db() {
  if (!globalThis.__sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL ist nicht gesetzt.");
    globalThis.__sql = postgres(url, postgresOptions(url, { max: 3, idle_timeout: 20, connect_timeout: CONNECT_TIMEOUT_SECONDS, onnotice: () => {} }) as postgres.Options<{}>);
  }
  return globalThis.__sql;
}

// Fehler, die auf einen abgebrochenen oder nicht zustande gekommenen
// Verbindungsaufbau hindeuten (postgres.js meldet sie je nach Ursache mit
// errno-Code oder als Timeout-Text). Abfragefehler (falsches SQL, Constraint)
// gehören nicht dazu und werden nicht wiederholt.
const RETRYABLE_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN"]);

export function isConnectionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code === "string" && RETRYABLE_CODES.has(code)) return true;
  const message = (err as { message?: unknown }).message;
  return (
    typeof message === "string" &&
    /connect|timeout|timed out|connection (terminated|reset|refused|closed)/i.test(message)
  );
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Führt run() aus und wiederholt es genau einmal, wenn der erste Versuch an
// einem Verbindungsfehler scheitert. Nur für Lesezugriffe gedacht, bei denen
// ein zweiter Versuch dasselbe Ergebnis liefert.
export async function withDbRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!isConnectionError(err)) throw err;
    await sleep(500);
    return await run();
  }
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
