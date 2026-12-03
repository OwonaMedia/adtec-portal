import { tenant } from "./tenant";

export const ROLE_KEYS = [
  "owner", "family", "architect", "engineer", "geotech", "site_manager", "contractor", "advisor", "lawyer", "staff", "marketer", "director", "client",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const MODULE_KEYS = [
  "overview", "tasks", "permits", "budget", "risks", "diary", "documents", "team", "codes", "my",
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

// 0 = kein Zugriff, 1 = ansehen, 2 = bearbeiten
export type Level = 0 | 1 | 2;

const row = (
  overview: Level, tasks: Level, permits: Level, budget: Level,
  risks: Level, diary: Level, documents: Level, team: Level, codes: Level = 0, my: Level = 0,
): Record<ModuleKey, Level> => ({ overview, tasks, permits, budget, risks, diary, documents, team, codes, my });

export const MATRIX: Record<RoleKey, Record<ModuleKey, Level>> = {
  //                 ov tk pm bu rk di dc tm
  owner:        row(2, 2, 2, 2, 2, 2, 2, 2, 2, 2),
  family:       row(1, 1, 1, 0, 1, 1, 1, 0),
  architect:    row(1, 2, 1, 0, 2, 1, 2, 0),
  engineer:     row(1, 2, 1, 0, 2, 1, 2, 0),
  geotech:      row(1, 2, 0, 0, 2, 1, 2, 0),
  site_manager: row(1, 2, 1, 1, 2, 2, 1, 0),
  contractor:   row(1, 2, 0, 0, 0, 1, 1, 0), // Aufgaben nur die eigenen
  advisor:      row(1, 1, 2, 0, 1, 0, 2, 0), // Notar, Geometer
  lawyer:       row(1, 1, 2, 0, 1, 0, 2, 0), // Anwalt: Genehmigungen und Dokumente bearbeiten
  staff:        row(1, 0, 0, 0, 0, 0, 0, 0, 2, 2), // Personal: Einloesungen erfassen
  marketer:     row(1, 0, 0, 0, 0, 0, 0, 0, 1), // Marketer: nur lesen, ohne Telefonnummern
  director:     row(1, 1, 1, 1, 1, 1, 1, 1, 1, 1), // Geschaeftsfuehrung: sieht alles, aendert nichts (schuetzt Marketer-Abrechnung)
  client:       row(1, 0, 0, 0, 0, 0, 0, 0, 0, 1), // Kunde: nur die eigenen Daten unter /my
};

export function isRole(v: string): v is RoleKey {
  return (ROLE_KEYS as readonly string[]).includes(v);
}

export function resolveLevel(
  matrixLevel: Level, mod: ModuleKey, role: string,
  cfg: { modules: readonly string[]; roleOverrides: Record<string, Record<string, number>> },
): Level {
  if (!cfg.modules.includes(mod)) return 0;
  const over = cfg.roleOverrides[role]?.[mod];
  if (over === 0 || over === 1 || over === 2) return over;
  return matrixLevel;
}

export function levelFor(role: string, mod: ModuleKey): Level {
  if (!isRole(role)) return 0;
  return resolveLevel(MATRIX[role][mod], mod, role, tenant());
}

// Rollen, die ein Besitzer per Einladung vergeben darf (nie eine zweite Besitzerrolle).
export const INVITABLE: RoleKey[] = ROLE_KEYS.filter((r) => r !== "owner");
