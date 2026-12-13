"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit, currentUser } from "@/lib/session";
import { translateText } from "@/lib/site-translate";
import { MAX_IMAGE_BYTES, detectImage, isSitePage, type SitePage } from "@/lib/site-content-core";
import { checkBlockInput, isBlockType, isUuid } from "@/lib/site-blocks-core";
import { loadAllBlocks, loadBlock } from "@/lib/site-blocks";

async function owner() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== "owner") redirect("/dashboard");
  return user;
}

function back(page: string, code: string): never {
  redirect(`/site?page=${encodeURIComponent(page)}&m=${encodeURIComponent(code)}#blocks`);
}

const norm = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();

type Pair = { en: string | null; fr: string | null };
type Settled = Pair & { note: "" | "translated" | "notranslation" };

// Wie bei den Plätzen: Hat der Owner nur eine Sprache geändert, wird die andere
// automatisch übersetzt. Schlägt die Übersetzung fehl, bleibt die gespeicherte
// Fassung der anderen Sprache stehen (beim Anlegen: leer) und der Code meldet es.
async function settle(now: Pair, input: Pair, multiline: boolean): Promise<Settled> {
  const enChanged = norm(input.en) !== norm(now.en);
  const frChanged = norm(input.fr) !== norm(now.fr);
  if (enChanged === frChanged) return { ...input, note: "" };
  const src = enChanged ? input.en : input.fr;
  if (!src) return { ...input, note: "" }; // Geänderte Seite geleert: andere bleibt, wie eingegeben.
  const from = enChanged ? "en" : "fr";
  const to = enChanged ? "fr" : "en";
  let translated: string | null;
  if (multiline) {
    // Zeilenweise übersetzen, damit die Absatzstruktur erhalten bleibt.
    const parts: string[] = [];
    translated = src;
    for (const line of src.split("\n")) {
      if (!line.trim()) { parts.push(""); continue; }
      const one = await translateText(line, from, to);
      if (!one) { translated = null; break; }
      parts.push(one);
    }
    if (translated) translated = parts.join("\n");
  } else {
    translated = await translateText(src, from, to);
  }
  if (!translated) {
    return enChanged
      ? { en: input.en, fr: now.fr, note: "notranslation" }
      : { en: now.en, fr: input.fr, note: "notranslation" };
  }
  return enChanged
    ? { en: input.en, fr: translated, note: "translated" }
    : { en: translated, fr: input.fr, note: "translated" };
}

const worst = (a: Settled["note"], b: Settled["note"]): Settled["note"] =>
  a === "notranslation" || b === "notranslation" ? "notranslation" : a === "translated" || b === "translated" ? "translated" : "";

// Bild aus dem Formular speichern (gleiche Prüfung wie bei den Plätzen:
// Dateikopf entscheidet, Grössenlimit aus site-content-core).
async function storeImage(form: FormData): Promise<{ mediaId: string } | { error: "size" | "type" | "nothing" }> {
  const file = form.get("file");
  if (!file || typeof file === "string" || file.size === 0) return { error: "nothing" };
  if (file.size > MAX_IMAGE_BYTES) return { error: "size" };
  const buf = Buffer.from(await file.arrayBuffer());
  const type = detectImage(buf);
  if (!type) return { error: "type" };
  const stored = await db()`insert into media_assets (content_type, bytes) values (${type}, ${buf}) returning id`;
  return { mediaId: String(stored[0].id) };
}

function formPage(form: FormData): SitePage {
  const page = String(form.get("page") ?? "");
  if (!isSitePage(page)) back("index", "unknown");
  return page as SitePage;
}

async function formBlock(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (!isUuid(id)) back("index", "unknown");
  const block = await loadBlock(id);
  if (!block) back("index", "unknown");
  return block;
}

export async function addBlock(form: FormData) {
  const user = await owner();
  const page = formPage(form);
  const type = String(form.get("type") ?? "");
  if (!isBlockType(type)) back(page, "unknown");
  const checked = checkBlockInput(type, {
    titleEn: String(form.get("title_en") ?? ""),
    titleFr: String(form.get("title_fr") ?? ""),
    bodyEn: String(form.get("body_en") ?? ""),
    bodyFr: String(form.get("body_fr") ?? ""),
    alt: String(form.get("alt") ?? ""),
  });
  if (!checked.ok) back(page, checked.code === "type" ? "unknown" : checked.code);
  const input = checked.value;

  let mediaId: string | null = null;
  if (type !== "text") {
    const stored = await storeImage(form);
    if ("error" in stored) back(page, stored.error);
    mediaId = stored.mediaId;
  }

  const empty: Pair = { en: null, fr: null };
  const title = await settle(empty, { en: input.titleEn, fr: input.titleFr }, false);
  const body = await settle(empty, { en: input.bodyEn, fr: input.bodyFr }, true);
  const sql = db();
  const next = await sql`select coalesce(max(position), -1) + 1 as pos from site_blocks where page = ${page}`;
  await sql`insert into site_blocks (page, position, type, title_en, title_fr, body_en, body_fr, media_id, alt, updated_by)
    values (${page}, ${Number(next[0].pos)}, ${type}, ${title.en}, ${title.fr}, ${body.en}, ${body.fr}, ${mediaId}, ${input.alt}, ${user.id})`;
  await audit(user.id, "site_block_add", `${page}/${type}`);
  back(page, worst(title.note, body.note) || "saved");
}

export async function saveBlock(form: FormData) {
  const user = await owner();
  const block = await formBlock(form);
  const page = block.page;
  const checked = checkBlockInput(block.type, {
    titleEn: String(form.get("title_en") ?? ""),
    titleFr: String(form.get("title_fr") ?? ""),
    bodyEn: String(form.get("body_en") ?? ""),
    bodyFr: String(form.get("body_fr") ?? ""),
    alt: String(form.get("alt") ?? ""),
  });
  if (!checked.ok) back(page, checked.code === "type" ? "unknown" : checked.code);
  const input = checked.value;

  let mediaId = block.mediaId;
  const file = form.get("file");
  if (block.type !== "text" && file && typeof file !== "string" && file.size > 0) {
    const stored = await storeImage(form);
    if ("error" in stored) back(page, stored.error);
    mediaId = stored.mediaId;
  }
  if (block.type !== "text" && !mediaId) back(page, "nothing");

  const title = await settle({ en: block.titleEn, fr: block.titleFr }, { en: input.titleEn, fr: input.titleFr }, false);
  const body = await settle({ en: block.bodyEn, fr: block.bodyFr }, { en: input.bodyEn, fr: input.bodyFr }, true);
  await db()`update site_blocks set title_en = ${title.en}, title_fr = ${title.fr},
      body_en = ${body.en}, body_fr = ${body.fr}, media_id = ${mediaId}, alt = ${input.alt},
      updated_by = ${user.id}, updated_at = now()
    where id = ${block.id}`;
  await audit(user.id, "site_block_edit", `${page}/${block.type}`);
  back(page, worst(title.note, body.note) || "saved");
}

export async function deleteBlock(form: FormData) {
  const user = await owner();
  const block = await formBlock(form);
  // Nur die Block-Zeile wird gelöscht; das Bild bleibt in media_assets bestehen.
  await db()`delete from site_blocks where id = ${block.id}`;
  await audit(user.id, "site_block_delete", `${block.page}/${block.type}`);
  back(block.page, "deleted");
}

export async function toggleBlock(form: FormData) {
  const user = await owner();
  const block = await formBlock(form);
  await db()`update site_blocks set visible = not visible, updated_by = ${user.id}, updated_at = now() where id = ${block.id}`;
  await audit(user.id, "site_block_toggle", `${block.page}/${block.type}`);
  back(block.page, "saved");
}

export async function moveBlock(form: FormData) {
  const user = await owner();
  const block = await formBlock(form);
  const dir = String(form.get("dir") ?? "");
  if (dir !== "up" && dir !== "down") back(block.page, "unknown");
  const all = await loadAllBlocks(block.page);
  const idx = all.findIndex((b) => b.id === block.id);
  const swap = dir === "up" ? idx - 1 : idx + 1;
  if (idx < 0 || swap < 0 || swap >= all.length) back(block.page, "unchanged");
  const ordered = [...all];
  [ordered[idx], ordered[swap]] = [ordered[swap], ordered[idx]];
  const sql = db();
  // Positionen lückenlos neu vergeben, damit die Reihenfolge eindeutig bleibt.
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i].position !== i) {
      await sql`update site_blocks set position = ${i}, updated_at = now() where id = ${ordered[i].id}`;
    }
  }
  await audit(user.id, "site_block_move", `${block.page}/${block.type}:${dir}`);
  back(block.page, "saved");
}
