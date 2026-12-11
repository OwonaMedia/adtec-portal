import { db } from "./db";
import pkg from "../package.json";

// App-Version: primaer die Version aus der package.json. Ein Deployment kann
// sie per APP_VERSION ueberstimmen (z. B. Release-Tag oder Git-Stand), ohne
// dass dafuer eine Code-Aenderung noetig ist.
export const APP_VERSION = process.env.APP_VERSION || pkg.version;

export type HealthReport = {
  status: "ok" | "error";
  app: string;
  schema: string | null;
};

// Genau eine billige, lesende Abfrage: scripts/migrate.mjs traegt jeden
// angewendeten Migrations-Dateinamen in schema_migrations ein. Der groesste
// Name ist der aktuelle Schema-Stand der Mandanten-Datenbank (die Dateinamen
// sind fortlaufend nummeriert, z. B. 0028_reels_script_length.sql). Eine leere
// Tabelle (frische DB, noch keine Migration) ergibt null.
export async function readSchemaVersion(): Promise<string | null> {
  const sql = db();
  const [row] = await sql`select max(name) as latest from schema_migrations`;
  return row?.latest ?? null;
}

// Die Abfrage ist injizierbar, damit Tests Antwort-Form und Fehlerverhalten
// ohne echte Datenbank pruefen koennen. Bei jedem DB-Fehler (nicht erreichbar,
// schema_migrations fehlt, ...) meldet der Bericht "error", statt zu werfen –
// die Route antwortet dann mit HTTP 503. Fehlermeldung, Verbindungsdaten und
// sonstige Interna fliessen nie in die Antwort.
export async function healthReport(
  readSchema: () => Promise<string | null> = readSchemaVersion,
): Promise<{ report: HealthReport; httpStatus: number }> {
  try {
    const schema = await readSchema();
    return { report: { status: "ok", app: APP_VERSION, schema }, httpStatus: 200 };
  } catch {
    return { report: { status: "error", app: APP_VERSION, schema: null }, httpStatus: 503 };
  }
}
