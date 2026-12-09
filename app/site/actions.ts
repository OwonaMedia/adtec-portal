"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit, currentUser } from "@/lib/session";
import { slotsOf } from "@/lib/site-content";
import {
  MAX_IMAGE_BYTES, MAX_META_DESCRIPTION, checkText, detectImage, isSitePage, type SitePage,
} from "@/lib/site-content-core";

async function owner() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== "owner") redirect("/dashboard");
  return user;
}

function back(page: string, code: string, slot?: string): never {
  const hash = slot ? `#${slot}` : "";
  redirect(`/site?page=${encodeURIComponent(page)}&m=${encodeURIComponent(code)}${hash}`);
}

// Nur Plätze, die es auf der Originalseite gibt. Beliebige Schlüssel kommen nicht in die Tabelle.
function known(form: FormData): { page: SitePage; slot: string; kind: "text" | "image" | "meta" } {
  const page = String(form.get("page") ?? "");
  const slot = String(form.get("slot") ?? "");
  if (!isSitePage(page)) back("index", "unknown");
  const hit = slotsOf(page).find((s) => s.slot === slot);
  if (!hit) back(page, "unknown");
  return { page, slot, kind: hit.kind };
}

export async function saveText(form: FormData) {
  const user = await owner();
  const { page, slot, kind } = known(form);
  if (kind === "image") back(page, "unknown", slot);
  const sql = db();
  const langs = kind === "meta" ? (["en"] as const) : (["en", "fr"] as const);
  const values: { lang: "en" | "fr"; value: string }[] = [];
  for (const lang of langs) {
    const max = slot === "m_description" ? MAX_META_DESCRIPTION : undefined;
    const checked = checkText(String(form.get(lang) ?? ""), max);
    if (!checked.ok) back(page, checked.code, slot);
    values.push({ lang, value: checked.value });
  }
  for (const { lang, value } of values) {
    await sql`insert into site_content (page, slot, lang, value, updated_by)
      values (${page}, ${slot}, ${lang}, ${value}, ${user.id})
      on conflict (page, slot, lang) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
  }
  await audit(user.id, "site_text", `${page}/${slot}`);
  back(page, "saved", slot);
}

export async function saveImage(form: FormData) {
  const user = await owner();
  const { page, slot, kind } = known(form);
  if (kind !== "image") back(page, "unknown", slot);
  const sql = db();
  const altRaw = String(form.get("alt") ?? "").trim();
  let alt: string | null = null;
  if (altRaw) {
    const checked = checkText(altRaw, 300);
    if (!checked.ok) back(page, checked.code, slot);
    alt = checked.value;
  }
  const file = form.get("file");
  let mediaId: string | null = null;
  if (file && typeof file !== "string" && file.size > 0) {
    if (file.size > MAX_IMAGE_BYTES) back(page, "size", slot);
    const buf = Buffer.from(await file.arrayBuffer());
    const type = detectImage(buf);
    if (!type) back(page, "type", slot);
    const stored = await sql`insert into media_assets (content_type, bytes) values (${type}, ${buf}) returning id`;
    mediaId = String(stored[0].id);
  } else if (alt === null) {
    back(page, "nothing", slot);
  }
  // Ohne neue Datei bleibt ein früher hochgeladenes Bild stehen, nur der Alternativtext ändert sich.
  await sql`insert into site_content (page, slot, lang, value, media_id, updated_by)
    values (${page}, ${slot}, 'all', ${alt}, ${mediaId}, ${user.id})
    on conflict (page, slot, lang) do update set
      value = case when ${alt}::text is null then site_content.value else excluded.value end,
      media_id = coalesce(excluded.media_id, site_content.media_id),
      updated_by = excluded.updated_by, updated_at = now()`;
  await audit(user.id, "site_image", `${page}/${slot}`);
  back(page, "saved", slot);
}

export async function resetSlot(form: FormData) {
  const user = await owner();
  const { page, slot } = known(form);
  await db()`delete from site_content where page = ${page} and slot = ${slot}`;
  await audit(user.id, "site_reset", `${page}/${slot}`);
  back(page, "reset", slot);
}
