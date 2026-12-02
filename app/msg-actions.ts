"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser, rateLimited } from "@/lib/session";
import { isRole, levelFor } from "@/lib/roles";
import { checkFiles, saveChecked, setFlash, type Checked } from "@/lib/files";

const body = (f: FormData) => String(f.get("body") ?? "").trim().slice(0, 2000);
const field = (f: FormData, k: string, max = 60) => String(f.get(k) ?? "").trim().slice(0, max);
const UUID = /^[0-9a-f-]{36}$/;

export async function postMessage(f: FormData) {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (u.role === "client") redirect("/my");
  const text = body(f);
  const channel = field(f, "channel");
  if (!text) redirect("/messages");
  if (await rateLimited("msg", 60, 600)) redirect("/messages");
  const back = String(f.get("channel") ?? "") === "dm" ? `/messages?v=dm&u=${field(f, "to", 40)}` : `/messages?v=ch&c=${encodeURIComponent(channel)}`;
  const files = await checkFiles(f.getAll("files"));
  if (files.error) {
    await setFlash(files.error, "msg", "-");
    redirect(back);
  }

  if (channel === "dm") {
    const to = field(f, "to", 40);
    if (!UUID.test(to) || to === u.id) redirect("/messages?v=dm");
    const rows = await db()`select id from users where id = ${to} and active`;
    if (!rows.length) redirect("/messages?v=dm");
    const made = await db()`insert into messages (channel, to_user, author_id, body) values ('dm', ${to}, ${u.id}, ${text}) returning id`;
    await saveChecked("message", String(made[0].id), files.items as Checked[], u.id);
    redirect(`/messages?v=dm&u=${to}`);
  }

  const role = channel.startsWith("role:") ? channel.slice(5) : null;
  const allowed = channel === "all" || (role !== null && isRole(role) && (u.role === "owner" || u.role === role));
  if (!allowed) redirect("/messages");
  const made = await db()`insert into messages (channel, author_id, body) values (${channel}, ${u.id}, ${text}) returning id`;
  await saveChecked("message", String(made[0].id), files.items as Checked[], u.id);
  redirect(`/messages?v=ch&c=${encodeURIComponent(channel)}`);
}

export async function postComment(f: FormData) {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (u.role === "client") redirect("/my");
  const text = body(f);
  const kind = field(f, "kind", 10);
  const ref = field(f, "ref", 40);
  if (!text || !UUID.test(ref) || (kind !== "task" && kind !== "permit")) redirect("/messages?v=th");
  if (await rateLimited("msg", 60, 600)) redirect("/messages?v=th");
  const files = await checkFiles(f.getAll("files"));
  if (files.error) {
    await setFlash(files.error, "msg", "-");
    redirect(`/messages?v=th&k=${kind}&id=${ref}`);
  }

  const ok = kind === "task"
    ? levelFor(u.role, "tasks") >= 1 &&
      (await db()`select 1 from tasks where id = ${ref} and (${u.role !== "contractor"} or assignee_role = ${u.role})`).length > 0
    : levelFor(u.role, "permits") >= 1 && (await db()`select 1 from permits where id = ${ref}`).length > 0;
  if (!ok) redirect("/messages?v=th");

  const made = await db()`insert into comments (kind, ref_id, author_id, body) values (${kind}, ${ref}, ${u.id}, ${text}) returning id`;
  await saveChecked("comment", String(made[0].id), files.items as Checked[], u.id);
  redirect(`/messages?v=th&k=${kind}&id=${ref}`);
}
