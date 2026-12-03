"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import postgres from "postgres";
import { customerNoFromSeq } from "@/lib/customer-no";
import { db } from "@/lib/db";
import { hashPassword, newToken, safeEqual, sha256, verifyPassword } from "@/lib/crypto";
import { tenant } from "@/lib/tenant";
import {
  audit, currentUser, endSession, rateLimited, requireUser, setLangCookie, startSession,
} from "@/lib/session";
import { INVITABLE, isRole } from "@/lib/roles";
import { isLang } from "@/lib/i18n";

const str = (f: FormData, k: string, max: number): string => String(f.get(k) ?? "").trim().slice(0, max);
const opt = (f: FormData, k: string, max: number): string | null => str(f, k, max) || null;
const date = (f: FormData, k: string): string | null => {
  const v = str(f, k, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
};
const pick = <T extends string>(v: string, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
const safePath = (p: string): string => (p.startsWith("/") && !p.startsWith("//") ? p : "/dashboard");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function nextCustomerNo(sql: postgres.Sql | postgres.TransactionSql): Promise<string> {
  const rows = await sql`select nextval('customer_no_seq')::int as n`;
  return customerNoFromSeq(tenant().customerNoPrefix, Number(rows[0].n));
}

// ---------- Anmeldung ----------

export async function login(f: FormData) {
  if (await rateLimited("login", 8, 900)) redirect("/login?e=limit");
  const email = str(f, "email", 200).toLowerCase();
  const password = String(f.get("password") ?? "");

  const rows = await db()`select id, password_hash, active from users where email = ${email}`;
  let userId: string | null = null;

  if (rows.length) {
    const ok = verifyPassword(password, rows[0].password_hash);
    if (ok && rows[0].active) userId = rows[0].id;
  } else {
    verifyPassword(password, null); // gleiche Rechenzeit wie bei bekanntem Konto
    // Erstanmeldung des Besitzers: nur solange es noch kein Konto gibt.
    const n = Number((await db()`select count(*)::int as n from users`)[0].n);
    const adminEmail = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
    const adminPassword = process.env.ADMIN_PASSWORD ?? "";
    if (n === 0 && adminEmail && adminPassword.length >= 12 && email === adminEmail && safeEqual(password, adminPassword)) {
      const customerNo = await nextCustomerNo(db());
      const created = await db()`insert into users (email, name, password_hash, role, lang, customer_no)
        values (${email}, 'Owner', ${hashPassword(password)}, 'owner', 'en', ${customerNo}) returning id`;
      userId = created[0].id;
      await audit(userId, "owner_created");
    }
  }

  if (!userId) redirect("/login?e=bad");
  await startSession(userId);
  await db()`update users set last_login_at = now() where id = ${userId}`;
  await audit(userId, "login");
  redirect("/dashboard");
}

export async function logout() {
  const u = await currentUser();
  await endSession();
  if (u) await audit(u.id, "logout");
  redirect("/login");
}

export async function setLang(f: FormData) {
  const lang = str(f, "lang", 2);
  const back = safePath(str(f, "back", 200));
  if (isLang(lang)) {
    await setLangCookie(lang);
    const u = await currentUser();
    if (u) await db()`update users set lang = ${lang} where id = ${u.id}`;
  }
  redirect(back);
}

// ---------- Einladungen ----------

export async function createInvitation(f: FormData) {
  const u = await requireUser("team", 2);
  const role = str(f, "role", 30);
  if (!isRole(role) || !INVITABLE.includes(role)) redirect("/team");
  const days = Math.min(30, Math.max(1, Math.floor(Number(str(f, "days", 3))) || 7));
  const label = opt(f, "label", 100);
  const token = newToken();
  await db()`insert into invitations (role, label, token_hash, expires_at, created_by)
    values (${role}, ${label}, ${sha256(token)}, now() + make_interval(days => ${days}::int), ${u.id})`;
  await audit(u.id, "invitation_created", `${role}${label ? ` / ${label}` : ""}`);
  // Klartext-Link wird nur einmalig über ein kurzlebiges Cookie angezeigt und nie gespeichert.
  (await cookies()).set("lw_newinvite", token, {
    httpOnly: true, secure: true, sameSite: "strict", path: "/team", maxAge: 120,
  });
  redirect("/team?new=1");
}

export async function revokeInvitation(id: string) {
  const u = await requireUser("team", 2);
  await db()`update invitations set revoked_at = now() where id = ${id} and used_at is null and revoked_at is null`;
  await audit(u.id, "invitation_revoked", id);
  revalidatePath("/team");
}

export async function acceptInvite(token: string, f: FormData) {
  if (await rateLimited("invite", 10, 900)) redirect(`/invite/${token}?e=limit`);
  const name = str(f, "name", 120);
  const email = str(f, "email", 200).toLowerCase();
  const password = String(f.get("password") ?? "");
  const lang = pick(str(f, "lang", 2), ["fr", "en"] as const, "fr");
  if (!name) redirect(`/invite/${token}?e=name`);
  if (!EMAIL_RE.test(email)) redirect(`/invite/${token}?e=email`);
  if (password.length < 12 || password.length > 200) redirect(`/invite/${token}?e=password`);

  const result: { id: string | null } = { id: null };
  let failure: "invalid" | "email" | null = null;
  try {
    await db().begin(async (tx) => {
      const inv = await tx`select id, role from invitations
        where token_hash = ${sha256(token)} and used_at is null and revoked_at is null and expires_at > now()
        for update`;
      if (!inv.length) throw new Error("invalid");
      const customerNo = await nextCustomerNo(tx);
      const created = await tx`insert into users (email, name, password_hash, role, lang, customer_no)
        values (${email}, ${name}, ${hashPassword(password)}, ${inv[0].role}, ${lang}, ${customerNo}) returning id`;
      await tx`update invitations set used_at = now(), used_by = ${created[0].id} where id = ${inv[0].id}`;
      result.id = created[0].id;
    });
  } catch (e) {
    failure = e instanceof Error && e.message === "invalid" ? "invalid" : "email";
  }
  const newUserId = result.id;
  if (failure || !newUserId) redirect(`/invite/${token}?e=${failure ?? "invalid"}`);
  await startSession(newUserId);
  await audit(newUserId, "invitation_accepted");
  redirect("/dashboard");
}

export async function setUserActive(id: string, active: boolean) {
  const u = await requireUser("team", 2);
  if (id === u.id) return; // Besitzer kann sich nicht selbst sperren
  await db()`update users set active = ${active} where id = ${id} and role <> 'owner'`;
  if (!active) await db()`delete from sessions where user_id = ${id}`;
  await audit(u.id, active ? "user_activated" : "user_deactivated", id);
  revalidatePath("/team");
}

// ---------- Aufgaben ----------

const scopeAll = (role: string) => role === "owner" || role === "site_manager";
const TASK_STATUS = ["open", "doing", "done", "blocked"] as const;
const AREAS = ["plot", "terrain", "design", "utilities", "site", "legal"] as const;

export async function addTask(f: FormData) {
  const u = await requireUser("tasks", 2);
  const title = str(f, "title", 300);
  if (!title) return;
  const assigneeRaw = str(f, "assignee", 30);
  const assignee = scopeAll(u.role) ? (isRole(assigneeRaw) ? assigneeRaw : null) : u.role;
  await db()`insert into tasks (area, title, description, assignee_role, due_date, created_by)
    values (${pick(str(f, "area", 20), AREAS, "site")}, ${title}, ${opt(f, "description", 2000)},
            ${assignee}, ${date(f, "due")}, ${u.id})`;
  revalidatePath("/tasks");
}

export async function setTaskStatus(id: string, f: FormData) {
  const u = await requireUser("tasks", 2);
  await db()`update tasks set status = ${pick(str(f, "status", 20), TASK_STATUS, "open")}, updated_at = now()
    where id = ${id} and (${scopeAll(u.role)} or assignee_role = ${u.role})`;
  revalidatePath("/tasks");
}

export async function removeTask(id: string) {
  const u = await requireUser("tasks", 2);
  if (u.role !== "owner") return;
  await db()`delete from tasks where id = ${id}`;
  await audit(u.id, "task_removed", id);
  revalidatePath("/tasks");
}

// ---------- Genehmigungen ----------

export async function setPermit(id: string, f: FormData) {
  await requireUser("permits", 2);
  await db()`update permits set status = ${pick(str(f, "status", 20), ["todo", "submitted", "approved", "rejected"] as const, "todo")},
    note = ${opt(f, "note", 1000)}, due_date = ${date(f, "due")}, updated_at = now() where id = ${id}`;
  revalidatePath("/permits");
}

// ---------- Budget ----------

export async function addBudget(f: FormData) {
  const u = await requireUser("budget", 2);
  const description = str(f, "description", 300);
  const amount = Math.round(Number(str(f, "amount", 20).replace(/\s/g, "").replace(",", ".")));
  if (!description || !Number.isFinite(amount) || amount < 0) return;
  await db()`insert into budget_items (category, description, amount_xaf, kind, note, created_by)
    values (${str(f, "category", 100) || "General"}, ${description}, ${amount},
            ${pick(str(f, "kind", 20), ["estimate", "quote", "actual"] as const, "estimate")},
            ${opt(f, "note", 500)}, ${u.id})`;
  revalidatePath("/budget");
}

export async function removeBudget(id: string) {
  const u = await requireUser("budget", 2);
  await db()`delete from budget_items where id = ${id}`;
  await audit(u.id, "budget_removed", id);
  revalidatePath("/budget");
}

// ---------- Risiken ----------

export async function addRisk(f: FormData) {
  const u = await requireUser("risks", 2);
  const title = str(f, "title", 300);
  if (!title) return;
  const ownerRaw = str(f, "owner", 30);
  const owner = scopeAll(u.role) ? (isRole(ownerRaw) ? ownerRaw : null) : u.role;
  await db()`insert into risks (title, description, severity, owner_role)
    values (${title}, ${opt(f, "description", 2000)},
            ${pick(str(f, "severity", 10), ["low", "medium", "high"] as const, "medium")}, ${owner})`;
  revalidatePath("/risks");
}

export async function setRisk(id: string, f: FormData) {
  const u = await requireUser("risks", 2);
  await db()`update risks set status = ${pick(str(f, "status", 20), ["open", "mitigated", "closed"] as const, "open")},
    updated_at = now() where id = ${id} and (${scopeAll(u.role)} or owner_role = ${u.role})`;
  revalidatePath("/risks");
}

// ---------- Bautagebuch ----------

export async function addDiary(f: FormData) {
  const u = await requireUser("diary", 2);
  const body = str(f, "body", 4000);
  if (!body) return;
  await db()`insert into diary (entry_date, weather, body, author_id)
    values (${date(f, "date") ?? new Date().toISOString().slice(0, 10)}, ${opt(f, "weather", 100)}, ${body}, ${u.id})`;
  revalidatePath("/diary");
}

// ---------- Dokumente ----------

export async function addDocument(f: FormData) {
  const u = await requireUser("documents", 2);
  const title = str(f, "title", 200);
  let url = str(f, "url", 1000);
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return;
    url = parsed.toString();
  } catch {
    return;
  }
  if (!title) return;
  await db()`insert into documents (title, kind, url, version, note, uploaded_by)
    values (${title}, ${pick(str(f, "kind", 20), ["plan", "report", "permit", "photo", "contract", "other"] as const, "other")},
            ${url}, ${opt(f, "version", 50)}, ${opt(f, "note", 500)}, ${u.id})`;
  revalidatePath("/documents");
}

export async function removeDocument(id: string) {
  const u = await requireUser("documents", 2);
  await db()`delete from documents where id = ${id} and (${u.role === "owner"} or uploaded_by = ${u.id})`;
  revalidatePath("/documents");
}
