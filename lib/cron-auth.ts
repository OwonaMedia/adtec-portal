import { createHash, timingSafeEqual } from "node:crypto";

export type CronAuth = "ok" | "missing" | "denied";

// Beide Seiten werden auf gleiche Länge gehasht, damit der Vergleich die Länge des Geheimnisses nicht verrät.
export function cronAuth(authorization: string | null, secret: string | undefined): CronAuth {
  if (!secret) return "missing";
  const match = /^Bearer (.*)$/i.exec(authorization ?? "");
  const given = match ? match[1] : "";
  const a = createHash("sha256").update(given, "utf8").digest();
  const b = createHash("sha256").update(secret, "utf8").digest();
  return timingSafeEqual(a, b) ? "ok" : "denied";
}

// Fehlende Variable: 503, der Job läuft nicht. Falscher Header: 401, ohne das Geheimnis zu nennen.
export function cronGate(authorization: string | null, secret: string | undefined): Response | null {
  const result = cronAuth(authorization, secret);
  if (result === "ok") return null;
  if (result === "missing") return new Response("unavailable", { status: 503 });
  return new Response("unauthorized", { status: 401 });
}
