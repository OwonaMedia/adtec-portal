// Dieselbe Regel wie postgresOptions in lib/db.ts. Migration und Konten laufen über node, nicht über den App-Import.
export function postgresOptions(url, extra = {}) {
  const options = { ...extra };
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
