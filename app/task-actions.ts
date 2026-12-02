"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit, currentUser, rateLimited, type User } from "@/lib/session";
import { isRole } from "@/lib/roles";
import { canCreate, canEditTask, canSeeTask, canWorkTask, type TaskScope } from "@/lib/task-rights";
import { checkFiles, saveChecked, setFlash, type Checked } from "@/lib/files";

const UUID = /^[0-9a-f-]{36}$/;
const AREAS = ["plot", "terrain", "design", "utilities", "site", "legal"];
const STATUSES = ["open", "doing", "done", "blocked"];
const PRIORITIES = ["low", "normal", "high"];

const str = (f: FormData, k: string, max: number): string => String(f.get(k) ?? "").trim().slice(0, max);
const pick = (v: string, list: string[], fallback: string): string => (list.includes(v) ? v : fallback);
const dateOrNull = (f: FormData, k: string): string | null => {
  const v = str(f, k, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
};
const safePath = (p: string): string => (p.startsWith("/") && !p.startsWith("//") ? p : "/tasks");

async function me(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

type TaskRow = TaskScope & { id: string; status: string; title: string };
async function load(id: string): Promise<TaskRow | null> {
  if (!UUID.test(id)) return null;
  const rows = await db()`select id, status, title, assignee_role, assignee_user, created_by from tasks where id = ${id}`;
  return rows.length ? (rows[0] as unknown as TaskRow) : null;
}

async function event(taskId: string, userId: string, kind: string, arg?: string | null) {
  await db()`insert into task_events (task_id, user_id, kind, arg) values (${taskId}, ${userId}, ${kind}, ${arg ?? null})`;
}

// "r:<rolle>" oder "u:<nutzer-id>" -> Rolle und Person.
async function parseAssignee(v: string): Promise<{ role: string | null; user: string | null; label: string }> {
  if (v.startsWith("r:") && isRole(v.slice(2))) return { role: v.slice(2), user: null, label: `role:${v.slice(2)}` };
  if (v.startsWith("u:") && UUID.test(v.slice(2))) {
    const rows = await db()`select id, name, role from users where id = ${v.slice(2)} and active`;
    if (rows.length) return { role: String(rows[0].role), user: String(rows[0].id), label: `user:${rows[0].name}` };
  }
  return { role: null, user: null, label: "" };
}

export async function createTask(f: FormData) {
  const u = await me();
  if (!canCreate(u)) redirect("/tasks");
  const title = str(f, "title", 300);
  if (!title) redirect("/tasks");
  const as = await parseAssignee(str(f, "assignee", 60));
  // Nicht-Verwalter stellen Anfragen an andere: Zuweisung ist Pflicht.
  if (!as.label && u.role !== "owner" && u.role !== "site_manager") redirect("/tasks");
  const rows = await db()`insert into tasks (area, title, description, assignee_role, assignee_user, due_date, priority, created_by)
    values (${pick(str(f, "area", 20), AREAS, "site")}, ${title}, ${str(f, "description", 2000) || null},
            ${as.role}, ${as.user}, ${dateOrNull(f, "due")}, ${pick(str(f, "priority", 10), PRIORITIES, "normal")}, ${u.id})
    returning id`;
  const id = String(rows[0].id);
  const lines = String(f.get("items") ?? "").split("\n").map((s) => s.trim().slice(0, 200)).filter(Boolean).slice(0, 25);
  for (const text of lines) await db()`insert into task_items (task_id, text) values (${id}, ${text})`;
  await event(id, u.id, "created");
  if (as.label) await event(id, u.id, "assign", as.label);
  await audit(u.id, "task_created", id);
  revalidatePath("/tasks");
  redirect(`/tasks/${id}`);
}

export async function updateTask(id: string, f: FormData) {
  const u = await me();
  const old = (await db()`select priority, due_date, assignee_role, assignee_user, created_by from tasks where id = ${id}`)[0];
  if (!old || !canEditTask(u, { assignee_role: null, assignee_user: null, created_by: old.created_by as string | null })) redirect("/tasks");
  const title = str(f, "title", 300);
  if (!title) redirect(`/tasks/${id}`);
  const as = await parseAssignee(str(f, "assignee", 60));
  const due = dateOrNull(f, "due");
  const prio = pick(str(f, "priority", 10), PRIORITIES, "normal");
  await db()`update tasks set title = ${title}, description = ${str(f, "description", 2000) || null},
      area = ${pick(str(f, "area", 20), AREAS, "site")}, priority = ${prio}, due_date = ${due},
      assignee_role = ${as.role}, assignee_user = ${as.user}, updated_at = now() where id = ${id}`;
  const oldDue = old.due_date ? new Date(old.due_date as string).toISOString().slice(0, 10) : null;
  if (oldDue !== due) await event(id, u.id, due ? "due" : "nodue", due);
  if (old.priority !== prio) await event(id, u.id, "priority", prio);
  if (old.assignee_role !== as.role || old.assignee_user !== as.user) {
    await event(id, u.id, as.label ? "assign" : "unassigned", as.label || null);
  }
  await audit(u.id, "task_updated", id);
  revalidatePath("/tasks");
  redirect(`/tasks/${id}`);
}

async function applyStatus(u: User, t: TaskRow, status: string) {
  const done = status === "done";
  await db()`update tasks set status = ${status}, updated_at = now(),
      completed_at = ${done ? new Date() : null}, completed_by = ${done ? u.id : null} where id = ${t.id}`;
  await event(t.id, u.id, "status", status);
}

export async function setTaskStatus(id: string, back: string, f: FormData) {
  const u = await me();
  const t = await load(id);
  if (!t || !canWorkTask(u, t)) redirect(safePath(back));
  await applyStatus(u, t, pick(str(f, "status", 10), STATUSES, "open"));
  revalidatePath("/tasks");
  redirect(safePath(back));
}

// Schnelles Abhaken / Wiederoeffnen.
export async function toggleDone(id: string, back: string) {
  const u = await me();
  const t = await load(id);
  if (!t || !canWorkTask(u, t)) redirect(safePath(back));
  await applyStatus(u, t, t.status === "done" ? "open" : "done");
  revalidatePath("/tasks");
  redirect(safePath(back));
}

export async function addItem(id: string, f: FormData) {
  const u = await me();
  const t = await load(id);
  const text = str(f, "text", 200);
  if (!t || !canWorkTask(u, t) || !text) redirect(`/tasks/${id}`);
  await db()`insert into task_items (task_id, text) values (${id}, ${text})`;
  revalidatePath(`/tasks/${id}`);
  redirect(`/tasks/${id}`);
}

async function itemTask(itemId: string): Promise<TaskRow | null> {
  if (!UUID.test(itemId)) return null;
  const rows = await db()`select t.id, t.status, t.title, t.assignee_role, t.assignee_user, t.created_by
    from task_items i join tasks t on t.id = i.task_id where i.id = ${itemId}`;
  return rows.length ? (rows[0] as unknown as TaskRow) : null;
}

export async function toggleItem(itemId: string) {
  const u = await me();
  const t = await itemTask(itemId);
  if (!t) redirect("/tasks");
  if (canWorkTask(u, t)) {
    await db()`update task_items set done = not done, done_by = case when done then null else ${u.id}::uuid end,
      done_at = case when done then null else now() end where id = ${itemId}`;
    revalidatePath(`/tasks/${t.id}`);
  }
  redirect(`/tasks/${t.id}`);
}

export async function removeItem(itemId: string) {
  const u = await me();
  const t = await itemTask(itemId);
  if (!t) redirect("/tasks");
  if (canWorkTask(u, t)) {
    await db()`delete from task_items where id = ${itemId}`;
    revalidatePath(`/tasks/${t.id}`);
  }
  redirect(`/tasks/${t.id}`);
}

export async function addTaskComment(id: string, f: FormData) {
  const u = await me();
  const t = await load(id);
  const body = str(f, "body", 2000);
  if (!t || !canSeeTask(u, t) || !body) redirect(`/tasks/${id}`);
  if (await rateLimited("msg", 60, 600)) redirect(`/tasks/${id}`);
  const files = await checkFiles(f.getAll("files"));
  if (files.error) {
    await setFlash(files.error, "tcomment", id);
    redirect(`/tasks/${id}`);
  }
  const made = await db()`insert into comments (kind, ref_id, author_id, body) values ('task', ${id}, ${u.id}, ${body}) returning id`;
  await saveChecked("comment", String(made[0].id), files.items as Checked[], u.id);
  revalidatePath(`/tasks/${id}`);
  redirect(`/tasks/${id}`);
}

export async function deleteTask(id: string) {
  const u = await me();
  const row = (await db()`select created_by from tasks where id = ${id}`)[0];
  if (!row || (u.role !== "owner" && !canEditTask(u, { assignee_role: null, assignee_user: null, created_by: row.created_by as string | null }))) redirect(`/tasks/${id}`);
  await db()`delete from tasks where id = ${id}`;
  await audit(u.id, "task_removed", id);
  revalidatePath("/tasks");
  redirect("/tasks");
}
