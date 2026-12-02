"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { currentUser, rateLimited, type User } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { createLinkCode } from "@/lib/assistant";
import { audit } from "@/lib/codes-service";

async function me(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}
async function staff(owner = false): Promise<User> {
  const u = await me();
  if (levelFor(u.role, "codes") < 2 || (owner && u.role !== "owner")) redirect("/chat");
  return u;
}
const str = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);

// Der Einmalcode wird nur kurz in einem httpOnly-Cookie gehalten, nicht in der URL.
export async function newLinkCode() {
  const u = await me();
  if (await rateLimited("linkcode", 5, 600)) redirect("/chat?m=limit");
  const r = await createLinkCode(db(), u.id);
  if (!r) redirect("/chat?m=error");
  (await cookies()).set("elcon_lc", r!.code, { httpOnly: true, secure: true, sameSite: "strict", path: "/chat", maxAge: 60 });
  redirect("/chat");
}

export async function closeHandoff(f: FormData) {
  const u = await staff();
  await db()`update handoffs set status = 'closed', closed_at = now() where id = ${str(f, "id", 40)} and status = 'open'`;
  await audit(db(), u.id, "handoff_closed", str(f, "id", 40));
  revalidatePath("/chat");
}

export async function saveKnowledge(f: FormData) {
  const u = await staff(true);
  const kind = str(f, "kind", 10), lang = str(f, "lang", 2);
  const title = str(f, "title", 120), body = str(f, "body", 1500);
  if (!["faq", "product", "service"].includes(kind) || !["en", "fr"].includes(lang) || !title || !body) redirect("/chat?m=invalid");
  const id = str(f, "id", 40);
  if (id) await db()`update knowledge set kind = ${kind}, lang = ${lang}, title = ${title}, keywords = ${str(f, "keywords", 300)}, body = ${body}, active = ${f.get("active") === "on"}, updated_at = now() where id = ${id}`;
  else await db()`insert into knowledge (kind, lang, title, keywords, body) values (${kind}, ${lang}, ${title}, ${str(f, "keywords", 300)}, ${body})`;
  await audit(db(), u.id, "knowledge_saved", title);
  redirect("/chat?m=saved");
}

export async function answerHandoff(f: FormData) {
  const u = await currentUser();
  if (!u || levelFor(u.role, "codes") < 2) redirect("/dashboard");
  const id = str(f, "id", 40), answer = str(f, "answer", 1000);
  if (!/^[0-9a-f-]{36}$/i.test(id) || !answer) redirect("/chat");
  await db()`update handoffs set answer = ${answer}, answered_by = ${u.id}, answered_at = now(), status = 'closed', closed_at = now()
    where id = ${id} and status = 'open' and answer is null`;
  await audit(db(), u.id, "handoff_answered", id);
  redirect("/chat");
}
