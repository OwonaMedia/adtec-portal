import { levelFor } from "./roles";
import type { User } from "./session";

export type TaskScope = { assignee_role: string | null; assignee_user: string | null; created_by?: string | null };

// Verwalten (alles sehen, jede Aufgabe aendern/umhaengen/loeschen): Besitzer und Bauleiter.
export const isManager = (u: User): boolean =>
  (u.role === "owner" || u.role === "site_manager") && levelFor(u.role, "tasks") >= 2;

// Anlegen und an andere vergeben ("Anfragen"): Verwalter plus Planer, Fachingenieure und Anwalt.
const CREATORS: readonly string[] = ["owner", "site_manager", "architect", "engineer", "geotech", "lawyer"];
export const canCreate = (u: User): boolean => CREATORS.includes(u.role) && levelFor(u.role, "tasks") >= 1;

// Bearbeiten/loeschen: Verwalter immer, Ersteller nur die eigenen Aufgaben.
export const canEditTask = (u: User, t: TaskScope): boolean =>
  isManager(u) || (canCreate(u) && !!t.created_by && t.created_by === u.id);

// Ansehen und kommentieren: Gewerke nur bei Aufgaben ihrer Rolle oder an sie persoenlich.
export const canSeeTask = (u: User, t: TaskScope): boolean =>
  levelFor(u.role, "tasks") >= 1 &&
  (u.role !== "contractor" || t.assignee_user === u.id || t.assignee_role === u.role);

// Abhaken, Status, Checkliste, Anhaenge: Verantwortliche, Verwalter und der Ersteller.
export const canWorkTask = (u: User, t: TaskScope): boolean => {
  if (levelFor(u.role, "tasks") < 1) return false;
  if (isManager(u)) return true;
  if (t.created_by && t.created_by === u.id) return true;
  return t.assignee_user ? t.assignee_user === u.id : t.assignee_role === u.role;
};

export const isMine = (u: User, t: TaskScope): boolean =>
  t.assignee_user ? t.assignee_user === u.id : t.assignee_role === u.role;
