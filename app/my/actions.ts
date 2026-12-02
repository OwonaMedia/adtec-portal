"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser, type User } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { normalizePhone } from "@/lib/codes-core";
import { audit } from "@/lib/codes-service";

const str = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);
const UUID = /^[0-9a-f-]{36}$/i;

async function editor(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (levelFor(u.role, "my") < 2) redirect("/my");
  return u;
}

// Zielkonto muss ein Kundenkonto sein.
async function target(f: FormData): Promise<string> {
  const id = str(f, "u", 40);
  const ok = UUID.test(id) && (await db()`select 1 from users where id = ${id} and role = 'client'`).length > 0;
  if (!ok) redirect("/my?m=client");
  return id;
}
const back = (id: string, m = "saved"): never => redirect(`/my?u=${id}&m=${m}`);
const num = (f: FormData, k: string) => { const n = Number(str(f, k, 15)); return Number.isInteger(n) && n >= 0 ? n : NaN; };
const date = (f: FormData, k: string) => { const v = str(f, k, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; };

export async function saveProject(f: FormData) {
  const e = await editor(); const u = await target(f);
  const name = str(f, "name", 120); if (!name) back(u, "invalid");
  const status = str(f, "status", 12);
  if (!["planned", "in_progress", "on_hold", "done"].includes(status)) back(u, "invalid");
  const p = str(f, "progress", 3); const progress = p === "" ? null : Number(p);
  if (progress !== null && !(Number.isInteger(progress) && progress >= 0 && progress <= 100)) back(u, "invalid");
  const phone = str(f, "contact_phone", 20) || null;
  const id = str(f, "id", 40);
  if (id && UUID.test(id)) await db()`update client_projects set name = ${name}, status = ${status}, progress_percent = ${progress}, note = ${str(f, "note", 1000) || null},
    contact_name = ${str(f, "contact_name", 80) || null}, contact_phone = ${phone}, updated_at = now() where id = ${id} and user_id = ${u}`;
  else await db()`insert into client_projects (user_id, name, status, progress_percent, note, contact_name, contact_phone)
    values (${u}, ${name}, ${status}, ${progress}, ${str(f, "note", 1000) || null}, ${str(f, "contact_name", 80) || null}, ${phone})`;
  await audit(db(), e.id, "client_project_saved", u); back(u);
}

export async function addMilestone(f: FormData) {
  const e = await editor(); const u = await target(f);
  const pid = str(f, "project", 40); const title = str(f, "title", 120);
  if (!UUID.test(pid) || !title) back(u, "invalid");
  await db()`insert into client_milestones (project_id, title, due_date, done_at)
    select id, ${title}, ${date(f, "due")}, ${date(f, "done")} from client_projects where id = ${pid} and user_id = ${u}`;
  await audit(db(), e.id, "client_milestone_added", u); back(u);
}

export async function saveBilling(f: FormData) {
  const e = await editor(); const u = await target(f);
  const kind = str(f, "kind", 8), status = str(f, "status", 10), number = str(f, "number", 40);
  const amount = num(f, "amount"), paid = num(f, "paid");
  const okStatus = ["open", "accepted", "declined", "paid", "partial", "overdue"].includes(status);
  if (!["quote", "invoice"].includes(kind) || !okStatus || !number || Number.isNaN(amount) || Number.isNaN(paid) || paid > amount) back(u, "invalid");
  await db()`insert into client_billing (user_id, kind, number, amount_xaf, status, due_date, paid_xaf)
    values (${u}, ${kind}, ${number}, ${amount}, ${status}, ${date(f, "due")}, ${paid})
    on conflict (user_id, number) do update set kind = excluded.kind, amount_xaf = excluded.amount_xaf, status = excluded.status, due_date = excluded.due_date, paid_xaf = excluded.paid_xaf`;
  await audit(db(), e.id, "client_billing_saved", u); back(u);
}

export async function addAppointment(f: FormData) {
  const e = await editor(); const u = await target(f);
  const title = str(f, "title", 120); const at = new Date(str(f, "starts", 25));
  if (!title || Number.isNaN(at.getTime())) back(u, "invalid");
  await db()`insert into client_appointments (user_id, title, starts_at, place) values (${u}, ${title}, ${at.toISOString()}, ${str(f, "place", 120) || null})`;
  await audit(db(), e.id, "client_appointment_added", u); back(u);
}

export async function addDoc(f: FormData) {
  const e = await editor(); const u = await target(f);
  const kind = str(f, "kind", 10), title = str(f, "title", 120), url = str(f, "url", 500);
  if (!["contract", "plan", "photo", "other"].includes(kind) || !title || !/^https:\/\//.test(url)) back(u, "invalid");
  await db()`insert into client_docs (user_id, kind, title, url) values (${u}, ${kind}, ${title}, ${url})`;
  await audit(db(), e.id, "client_doc_added", u); back(u);
}

export async function saveClientPhone(f: FormData) {
  const e = await editor(); const u = await target(f);
  const raw = str(f, "phone", 20);
  const phone = raw === "" ? null : normalizePhone(raw);
  if (raw !== "" && !phone) back(u, "invalid");
  await db()`update users set phone = ${phone} where id = ${u}`;
  await audit(db(), e.id, "client_phone_saved", u); back(u);
}

const ITEMS = ["application", "urban_cert", "ownership", "bill_of_works", "site_plan", "execution_plans", "drainage_plan", "structural_calc", "eia"];

export async function savePermit(f: FormData) {
  const e = await editor(); const u = await target(f);
  const responsible = str(f, "responsible", 8), status = str(f, "status", 14);
  if (!["open", "el", "client"].includes(responsible) || !["not_started", "preparing", "submitted", "notice_posted", "in_review", "approved", "refused"].includes(status)) back(u, "invalid");
  const sub = date(f, "submitted"), appr = date(f, "approved");
  if (["submitted", "notice_posted", "in_review", "approved"].includes(status) && !sub) back(u, "invalid");
  if (status === "approved" && !appr) back(u, "invalid");
  await db().begin(async (tx) => {
    await tx`insert into client_permits (user_id, responsible, status, submitted_on, receipt_ref, approved_on, note)
      values (${u}, ${responsible}, ${status}, ${sub}, ${str(f, "receipt", 60) || null}, ${appr}, ${str(f, "note", 1000) || null})
      on conflict (user_id) do update set responsible = excluded.responsible, status = excluded.status, submitted_on = excluded.submitted_on,
        receipt_ref = excluded.receipt_ref, approved_on = excluded.approved_on, note = excluded.note, updated_at = now()`;
    for (const it of ITEMS) {
      const st = str(f, `item_${it}`, 12);
      if (["missing", "ready", "submitted", "not_needed"].includes(st))
        await tx`insert into client_permit_items (user_id, item, state) values (${u}, ${it}, ${st}) on conflict (user_id, item) do update set state = excluded.state`;
    }
  });
  await audit(db(), e.id, "client_permit_saved", u); back(u);
}

export async function saveMediaConsent(f: FormData) {
  const e = await editor(); const u = await target(f);
  const purpose = str(f, "purpose", 5), action = str(f, "action", 9);
  const scope = str(f, "scope", 300), evidence = str(f, "evidence", 200);
  if (!["photo", "name"].includes(purpose) || !["given", "withdrawn"].includes(action) || !scope || !evidence) back(u, "invalid");
  await db()`insert into media_consents (user_id, purpose, action, scope, channels, valid_until, text_version, evidence_ref, recorded_by)
    values (${u}, ${purpose}, ${action}, ${scope}, ${str(f, "channels", 200) || null}, ${date(f, "until")}, ${str(f, "version", 40) || "unversioned"}, ${evidence}, ${e.id})`;
  await audit(db(), e.id, "client_media_consent_" + action, u); back(u);
}

// Kunde widerruft eigene Einwilligung selbst; gilt sofort, Eintrag bleibt als Nachweis.
export async function withdrawOwnMedia(f: FormData) {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (u.role !== "client") redirect("/my");
  const purpose = str(f, "purpose", 5), scope = str(f, "scope", 300);
  const cur = await db()`select action, channels, valid_until, text_version from media_consents where user_id = ${u.id} and purpose = ${purpose} and scope = ${scope} order by id desc limit 1`;
  if (cur.length === 0 || cur[0].action !== "given") redirect("/my?m=invalid");
  await db()`insert into media_consents (user_id, purpose, action, scope, channels, valid_until, text_version, evidence_ref, recorded_by)
    values (${u.id}, ${purpose}, 'withdrawn', ${scope}, ${cur[0].channels}, ${cur[0].valid_until}, ${cur[0].text_version}, 'web-self-withdrawal', ${u.id})`;
  await audit(db(), u.id, "client_media_consent_withdrawn_self", u.id);
  redirect("/my?m=saved");
}
