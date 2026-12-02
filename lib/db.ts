import postgres from "postgres";

declare global {
  // eslint-disable-next-line no-var
  var __sql: ReturnType<typeof postgres> | undefined;
}

export function db() {
  if (!globalThis.__sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL ist nicht gesetzt.");
    globalThis.__sql = postgres(url, { max: 3, idle_timeout: 20, onnotice: () => {} });
  }
  return globalThis.__sql;
}
