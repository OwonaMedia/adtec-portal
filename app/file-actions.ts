"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit, currentUser, requireUser } from "@/lib/session";
import { access, checkFiles, isKind, saveChecked, setFlash } from "@/lib/files";

const safePath = (p: string): string => (p.startsWith("/") && !p.startsWith("//") ? p : "/dashboard");
const bare = (p: string): string => p.split("?")[0];
const DOC_KINDS = ["plan", "report", "permit", "photo", "contract", "other"] as const;
const str = (f: FormData, k: string, max: number): string => String(f.get(k) ?? "").trim().slice(0, max);

export async function uploadFiles(kind: string, ownerId: string, back: string, f: FormData) {
  const u = await currentUser();
  if (!u) redirect("/login");
  const path = safePath(back);
  if (!isKind(kind)) redirect(path);
  const a = await access(u, kind, ownerId);
  if (!a.write) redirect(path);
  const res = await checkFiles(f.getAll("files"));
  if (res.error) {
    await setFlash(res.error, kind, ownerId);
    redirect(path);
  }
  if (res.items.length === 0) {
    await setFlash("empty", kind, ownerId);
    redirect(path);
  }
  await saveChecked(kind, ownerId, res.items, u.id);
  await audit(u.id, "file_added", `${kind}/${ownerId}`);
  revalidatePath(bare(path));
  redirect(path);
}

export async function removeFile(id: string, back: string) {
  const u = await currentUser();
  if (!u) redirect("/login");
  const path = safePath(back);
  await db()`delete from attachments where id = ${id} and (${u.role === "owner"} or uploaded_by = ${u.id})`;
  await audit(u.id, "file_removed", id);
  revalidatePath(bare(path));
  redirect(path);
}

export async function addDocumentFile(f: FormData) {
  const u = await requireUser("documents", 2);
  const title = str(f, "title", 200);
  if (!title) redirect("/documents");
  const kindRaw = str(f, "kind", 20);
  const kind = (DOC_KINDS as readonly string[]).includes(kindRaw) ? kindRaw : "other";
  const res = await checkFiles(f.getAll("files"));
  if (res.error || res.items.length === 0) {
    await setFlash(res.error ?? "empty", "document", "new");
    redirect("/documents");
  }
  const rows = await db()`insert into documents (title, kind, url, version, note, uploaded_by)
    values (${title}, ${kind}, null, ${str(f, "version", 50) || null}, ${str(f, "note", 500) || null}, ${u.id}) returning id`;
  await saveChecked("document", String(rows[0].id), res.items, u.id);
  await audit(u.id, "document_uploaded", String(rows[0].id));
  revalidatePath("/documents");
  redirect("/documents");
}
