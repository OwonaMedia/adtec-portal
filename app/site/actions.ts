"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit, currentUser } from "@/lib/session";
import { loadOverrides, slotsOf } from "@/lib/site-content";
import { translateText } from "@/lib/site-translate";
import { isTheme } from "@/lib/site-themes";
import {
  MAX_IMAGE_BYTES, MAX_META_DESCRIPTION, checkText, detectImage, effectiveValues, isSitePage, type SitePage,
} from "@/lib/site-content-core";

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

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
  const put = (lang: "en" | "fr", value: string) => sql`insert into site_content (page, slot, lang, value, updated_by)
    values (${page}, ${slot}, ${lang}, ${value}, ${user.id})
    on conflict (page, slot, lang) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;

  if (kind === "meta") {
    const checked = checkText(String(form.get("en") ?? ""), slot === "m_description" ? MAX_META_DESCRIPTION : undefined);
    if (!checked.ok) back(page, checked.code, slot);
    await put("en", checked.value);
    await audit(user.id, "site_text", `${page}/${slot}`);
    back(page, "saved", slot);
  }

  const en = checkText(String(form.get("en") ?? ""));
  if (!en.ok) back(page, en.code, slot);
  const fr = checkText(String(form.get("fr") ?? ""));
  if (!fr.ok) back(page, fr.code, slot);

  // Was die Seite heute zeigt. Nur die Sprache, die der Owner geändert hat, gilt als Vorlage.
  const now = effectiveValues(slotsOf(page), await loadOverrides(page)).text[slot];
  const enChanged = norm(en.value) !== norm(now.en);
  const frChanged = norm(fr.value) !== norm(now.fr);
  if (!enChanged && !frChanged) back(page, "unchanged", slot);

  let outEn = en.value;
  let outFr = fr.value;
  let code = "saved";
  if (enChanged !== frChanged) {
    const from = enChanged ? "en" : "fr";
    const to = enChanged ? "fr" : "en";
    const translated = await translateText(enChanged ? en.value : fr.value, from, to);
    if (translated) {
      if (enChanged) outFr = translated; else outEn = translated;
      code = "translated";
    } else {
      // Die andere Sprache bleibt, wie sie war. Der Owner schreibt sie selbst.
      if (enChanged) outFr = now.fr; else outEn = now.en;
      code = "notranslation";
    }
  }
  await put("en", outEn);
  await put("fr", outFr);
  await audit(user.id, "site_text", `${page}/${slot}${code === "translated" ? " (auto-translated)" : ""}`);
  back(page, code, slot);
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

// Website-Stil für alle 6 Seiten zugleich. Nur Namen aus der Allowlist kommen in die Tabelle.
export async function saveTheme(form: FormData) {
  const user = await owner();
  const theme = String(form.get("theme") ?? "");
  if (!isTheme(theme)) redirect("/site?m=unknown");
  await db()`insert into site_settings (key, value, updated_by)
    values ('theme', ${theme}, ${user.id})
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
  await audit(user.id, "site_theme", theme);
  redirect("/site?m=saved");
}
