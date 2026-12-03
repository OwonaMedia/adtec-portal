const CREDENTIAL_URL = /([a-z][a-z0-9+.-]*:\/\/)[^\s/@]*:[^\s/@]*@/gi;

export function redactSecrets(text: string): string {
  return text
    .replace(CREDENTIAL_URL, "$1***@")
    .replace(/Bearer\s+\S+/gi, "Bearer ***")
    .replace(/\b(password|passwd|secret|token|api_key|authorization)=([^\s&]+)/gi, "$1=***");
}

export function jobErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/Datei fehlt|Konfiguration|TENANT_ID|Mandantendatei/.test(message)) return "config";
  if (/DATABASE_URL|ECONNREFUSED|ECONNRESET|ENOTFOUND|CONNECT_TIMEOUT|certificate|sslmode/i.test(message)) return "database";
  return "failed";
}

export function logJobError(label: string, error: unknown): string {
  const err = error instanceof Error ? error : new Error("failed");
  const stack = (err.stack ?? "").split("\n").slice(0, 6).join("\n");
  console.error(redactSecrets(`${label}: ${err.name}: ${err.message}\n${stack}`));
  return jobErrorCode(err);
}
