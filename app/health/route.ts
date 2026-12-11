import { healthReport } from "@/lib/health";

export const dynamic = "force-dynamic";

// Oeffentlicher Rollout-Check je Mandant (Ring-Gate beim Rolling): liefert nur
// die App-Version und den Schema-Stand der Datenbank – keine Inhalte, keine
// Personendaten, keine Interna. Der ausfuehrliche Queue-/Versand-Check bleibt
// unveraendert und geschuetzt unter /api/health (CRON_SECRET).
export async function GET() {
  const { report, httpStatus } = await healthReport();
  return Response.json(report, { status: httpStatus });
}
