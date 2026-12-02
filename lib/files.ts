import { cookies } from "next/headers";
import { db } from "./db";
import { levelFor } from "./roles";
import type { User } from "./session";

export type Att = { id: string; owner_id: string; name: string; mime: string; size: number; uploaded_by: string | null };
export type Kind = "task" | "permit" | "risk" | "diary" | "document" | "comment" | "message";
const KINDS: readonly string[] = ["task", "permit", "risk", "diary", "document", "comment", "message"];
export const isKind = (v: string): v is Kind => KINDS.includes(v);

const MAX_TOTAL = 4 * 1024 * 1024;
const MAX_FILES = 5;
export const ACCEPT = ".pdf,.docx,.jpg,.jpeg,.png";
const UUID = /^[0-9a-f-]{36}$/;

const MIME = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  png: "image/png",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

// Endung UND Dateikopf müssen zusammenpassen.
function detect(name: string, b: Buffer): string | null {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  if (ext === "pdf" && b.subarray(0, 5).toString("latin1") === "%PDF-") return MIME.pdf;
  if ((ext === "jpg" || ext === "jpeg") && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return MIME.jpg;
  if (ext === "png" && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return MIME.png;
  if (ext === "docx" && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4 && b.includes("word/")) return MIME.docx;
  return null;
}

const cleanName = (n: string): string =>
  // eslint-disable-next-line no-control-regex
  n.replace(/[\\/\u0000-\u001f"<>|:*?]/g, "_").trim().slice(-120) || "file";

export type Checked = { name: string; mime: string; buf: Buffer };
export type CheckResult = { items: Checked[]; error: null | "type" | "size" | "count" };

export async function checkFiles(entries: FormDataEntryValue[]): Promise<CheckResult> {
  const files = entries.filter((x): x is File => typeof x !== "string" && x.size > 0);
  if (files.length === 0) return { items: [], error: null };
  if (files.length > MAX_FILES) return { items: [], error: "count" };
  if (files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL) return { items: [], error: "size" };
  const items: Checked[] = [];
  for (const f of files) {
    const buf = Buffer.from(await f.arrayBuffer());
    const name = cleanName(f.name);
    const mime = detect(name, buf);
    if (!mime) return { items: [], error: "type" };
    items.push({ name, mime, buf });
  }
  return { items, error: null };
}

export async function saveChecked(kind: Kind, ownerId: string, items: Checked[], userId: string) {
  for (const it of items) {
    await db()`insert into attachments (kind, owner_id, name, mime, size, data, uploaded_by)
      values (${kind}, ${ownerId}, ${it.name}, ${it.mime}, ${it.buf.length}, ${it.buf}, ${userId})`;
  }
}

export async function attachmentsFor(kind: Kind, ids: string[]): Promise<Map<string, Att[]>> {
  const map = new Map<string, Att[]>();
  if (ids.length === 0) return map;
  const rows = (await db()`select id, owner_id, name, mime, size, uploaded_by from attachments
    where kind = ${kind} and owner_id in ${db()(ids)} order by created_at`) as unknown as Att[];
  for (const r of rows) {
    const list = map.get(r.owner_id) ?? [];
    list.push(r);
    map.set(r.owner_id, list);
  }
  return map;
}

// Kurzlebiger Hinweis nach fehlgeschlagenem Upload: "code|art|id".
export async function setFlash(code: string, kind: string, id: string) {
  (await cookies()).set("lw_fileerr", `${code}|${kind}|${id}`, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 15,
  });
}
export async function readFlash(kind: string, id: string): Promise<string | null> {
  const v = (await cookies()).get("lw_fileerr")?.value ?? "";
  const [code, k, i] = v.split("|");
  return k === kind && i === id ? code : null;
}

// Wer darf einen Anhang zu einem Eintrag lesen bzw. hinzufügen?
export async function access(u: User, kind: Kind, id: string): Promise<{ read: boolean; write: boolean }> {
  const none = { read: false, write: false };
  if (!UUID.test(id) || u.role === "client") return none;
  const scopeAll = u.role === "owner" || u.role === "site_manager";
  switch (kind) {
    case "task": {
      const r = await db()`select assignee_role, assignee_user, created_by from tasks where id = ${id}`;
      if (!r.length) return none;
      const lvl = levelFor(u.role, "tasks");
      const mine = r[0].assignee_user ? r[0].assignee_user === u.id : r[0].assignee_role === u.role;
      const visible = r[0].assignee_user === u.id || r[0].assignee_role === u.role;
      return { read: lvl >= 1 && (u.role !== "contractor" || visible), write: lvl >= 1 && (scopeAll || mine || r[0].created_by === u.id) };
    }
    case "permit": {
      const r = await db()`select 1 from permits where id = ${id}`;
      const lvl = levelFor(u.role, "permits");
      return r.length ? { read: lvl >= 1, write: lvl >= 2 } : none;
    }
    case "risk": {
      const r = await db()`select owner_role from risks where id = ${id}`;
      if (!r.length) return none;
      const lvl = levelFor(u.role, "risks");
      return { read: lvl >= 1, write: lvl >= 2 && (scopeAll || r[0].owner_role === u.role) };
    }
    case "diary": {
      const r = await db()`select 1 from diary where id = ${id}`;
      const lvl = levelFor(u.role, "diary");
      return r.length ? { read: lvl >= 1, write: lvl >= 2 } : none;
    }
    case "document": {
      const r = await db()`select 1 from documents where id = ${id}`;
      const lvl = levelFor(u.role, "documents");
      return r.length ? { read: lvl >= 1, write: lvl >= 2 } : none;
    }
    case "comment": {
      const r = await db()`select kind, ref_id from comments where id = ${id}`;
      if (!r.length || !isKind(String(r[0].kind))) return none;
      const parent = await access(u, r[0].kind as Kind, String(r[0].ref_id));
      return { read: parent.read, write: false };
    }
    case "message": {
      const r = await db()`select channel, to_user, author_id from messages where id = ${id}`;
      if (!r.length) return none;
      const ch = String(r[0].channel);
      const read =
        ch === "all" ||
        (ch.startsWith("role:") && (u.role === "owner" || ch.slice(5) === u.role)) ||
        (ch === "dm" && (r[0].author_id === u.id || r[0].to_user === u.id));
      return { read, write: false };
    }
  }
  return none;
}
