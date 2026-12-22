import { execFile } from "node:child_process";
import path from "node:path";

// C3-Andockung der Blog-Cover-Reparatur an das geteilte Repair-Modul
// (repair_consult.py, Server-Modul unter /opt – KEINE Kopie in diesem Repo).
// Konzept-Ergänzung C3 (Firmin, 19.12.2026): Vor jeder Korrektur erst die
// Direkt-Konsultation (Quellen selbst abrufen + DeepSeek-Urteil), Beleg ins
// Repair-Gedächtnis des jeweiligen Systems, Ausgang danach festhalten.
//
// Aufrufweg: Diese Datei spricht das Python-Modul nicht direkt an, sondern
// über die dünne Brücke ops/repair_consult_bridge.py (JSON über stdin/stdout).
// Die Brücke importiert das Server-Modul; ist es nicht erreichbar, gilt die
// Konsultation als nicht verfügbar (fail-closed, siehe unten).
//
// System-ID je Mandant: "tenant-<id>" (z. B. "tenant-adtec"). Die Form mit
// Doppelpunkt ("tenant:<id>") lehnt das Modul ab – seine ID-Prüfung erlaubt
// nur [a-z0-9_-] (am echten Modul belegt: ValueError). Die Bindestrich-Form
// hält die Gedächtnisse trotzdem strikt je Mandant getrennt (eigene
// SQLite-Datei je System-ID), die Refs lesen sich als
// "mem:tenant-adtec:case:<n>".
//
// Modi (Env REPAIR_CONSULT_MODE, Default "off"):
//   off     – kein Brücken-Aufruf, Verhalten exakt wie Repair Stufe 1.
//   shadow  – konsultieren + Refs protokollieren, nie blockieren.
//   enforce – ohne Beleg (Konsultation nicht ok ODER Brücke nicht
//             erreichbar) keine Korrektur: Eskalation statt Zweitdurchlauf.
// Fehler der Brücke werfen nie in den Blog-Lauf hinein; sie zählen als
// "kein Beleg" und werden nur über reason sichtbar.

export type RepairConsultMode = "off" | "shadow" | "enforce";

export type CoverConsult = {
  mode: RepairConsultMode;
  consultationRef: string;
  memoryRef: string;
  evidenceOk: boolean;
  blockCorrection: boolean;
  reason: string;
};

export type ConsultRunner = (
  request: Record<string, unknown>,
  env: NodeJS.ProcessEnv,
) => Promise<Record<string, unknown> | null>;

const COVER_SIGNATURE = "cover_generation_failed";
const COVER_ACTION = "second_pass";
const SYSTEM_ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const BRIDGE_TIMEOUT_MS = 120_000;

export function repairConsultMode(env: NodeJS.ProcessEnv): RepairConsultMode {
  const raw = (env.REPAIR_CONSULT_MODE ?? "").trim().toLowerCase();
  return raw === "shadow" || raw === "enforce" ? raw : "off";
}

export function tenantRepairSystemId(tenantId: string): string | null {
  const id = `tenant-${String(tenantId ?? "").trim().toLowerCase()}`;
  return SYSTEM_ID_RE.test(id) ? id : null;
}

// Standard-Runner: startet die Brücke als eigenen Prozess. Jede Störung
// (Python fehlt, Brücke fehlt, Timeout, kein JSON) ergibt null = kein Beleg.
export const defaultConsultRunner: ConsultRunner = (request, env) =>
  new Promise((resolve) => {
    const bridge = (env.REPAIR_CONSULT_BRIDGE ?? "").trim() || path.join(process.cwd(), "ops", "repair_consult_bridge.py");
    const python = (env.REPAIR_CONSULT_PYTHON ?? "").trim() || "python3";
    execFile(
      python,
      [bridge],
      { env, timeout: BRIDGE_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error) return resolve(null);
        try {
          const parsed = JSON.parse(String(stdout)) as Record<string, unknown>;
          resolve(parsed && typeof parsed === "object" && !("error" in parsed) ? parsed : null);
        } catch {
          resolve(null);
        }
      },
    );
  });

// Konsultation VOR der Korrektur (zweiter Cover-Durchlauf). Liefert null im
// off-Modus (dann läuft alles wie bisher); sonst immer ein Ergebnis – im
// Zweifel ohne Beleg und, nur in enforce, mit Blockade.
export async function consultBeforeCoverRepair(opts: {
  tenantId: string;
  jobId?: string;
  env: NodeJS.ProcessEnv;
  runner?: ConsultRunner;
}): Promise<CoverConsult | null> {
  const mode = repairConsultMode(opts.env);
  if (mode === "off") return null;
  const system = tenantRepairSystemId(opts.tenantId);
  const unavailable: CoverConsult = {
    mode,
    consultationRef: "",
    memoryRef: "",
    evidenceOk: false,
    blockCorrection: mode === "enforce",
    reason: "consult_unavailable",
  };
  if (!system) return { ...unavailable, reason: "invalid_system_id" };
  const runner = opts.runner ?? defaultConsultRunner;
  const res = await runner(
    {
      op: "consult",
      system,
      signature: COVER_SIGNATURE,
      symptom: "cover generation failed on all configured credential pairs in the first pass",
      context: "tenant blog image station; the correction is exactly one second pass with the identical prompt",
      stage: "image",
      action: COVER_ACTION,
      action_source: "repair",
      job_id: opts.jobId ?? "",
      allowed_actions: [COVER_ACTION],
    },
    opts.env,
  ).catch(() => null);
  if (!res) return unavailable;
  return {
    mode,
    consultationRef: String(res.consultation_ref ?? ""),
    memoryRef: String(res.memory_ref ?? ""),
    evidenceOk: Boolean(res.evidence_ok),
    // Das Modul setzt block_correction selbst (nur enforce, nie shadow).
    // Ein shadow-Ergebnis blockiert hier grundsätzlich nicht mit.
    blockCorrection: mode === "enforce" && Boolean(res.block_correction),
    reason: String(res.reason ?? ""),
  };
}

// Ausgang der Korrektur im Gedächtnis desselben Mandanten festhalten
// (mark_outcome des Moduls). Läuft nur, wenn vorher konsultiert wurde
// (Modus nicht off); Fehler werden geschluckt – der Blog-Lauf hängt nie
// an der Protokollierung.
export async function markCoverRepairOutcome(opts: {
  tenantId: string;
  jobId?: string;
  env: NodeJS.ProcessEnv;
  runner?: ConsultRunner;
  helped: boolean;
  note: string;
}): Promise<void> {
  if (repairConsultMode(opts.env) === "off") return;
  const system = tenantRepairSystemId(opts.tenantId);
  if (!system) return;
  const runner = opts.runner ?? defaultConsultRunner;
  await runner(
    {
      op: "outcome",
      system,
      helped: opts.helped,
      job_id: opts.jobId ?? "",
      signature: COVER_SIGNATURE,
      action: COVER_ACTION,
      note: opts.note,
    },
    opts.env,
  ).catch(() => null);
}
