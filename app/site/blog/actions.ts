"use server";

import { redirect } from "next/navigation";
import { DRAFT_LIMITS } from "@/lib/content-gen";
import { db } from "@/lib/db";
import { audit, currentUser } from "@/lib/session";
import { MAX_IMAGE_BYTES, checkText, detectImage } from "@/lib/site-content-core";
import { translateText, type SiteLang } from "@/lib/site-translate";
import { loadSocialConfig } from "@/lib/social-config";
import { loadTenant, tenantIdFrom } from "@/lib/tenant";
import {
  blogPostBySlug,
  checkBody,
  createBlogPost,
  excerptFromBody,
  setBlogStatus,
  translateBody,
  updateBlogPost,
  servicesOf,
  type BlogPostInput,
} from "@/lib/blog-admin";

async function owner() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== "owner") redirect("/dashboard");
  return user;
}

function back(code: string, edit?: string): never {
  const query = edit ? `?edit=${encodeURIComponent(edit)}&m=${code}` : `?m=${code}`;
  redirect(`/site/blog${query}`);
}

// Titel/Kurzbeschreibung: eine Zeile wie bei /site. Beitragstext: Markdown,
// Zeilenumbrüche bleiben (checkBody statt checkText).
type Texts = {
  titleEn: string;
  titleFr: string;
  excerptEn: string;
  excerptFr: string;
  bodyEn: string;
  bodyFr: string;
};

async function completeTexts(
  form: FormData,
  existing: { en: Texts; fr: Texts } | null,
): Promise<{ ok: true; texts: Texts; code: "saved" | "translated" | "notranslation" } | { ok: false; code: string }> {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const titleEn = checkText(String(form.get("title_en") ?? ""), DRAFT_LIMITS.title);
  if (!titleEn.ok) return { ok: false, code: titleEn.code };
  const bodyEn = checkBody(String(form.get("body_en") ?? ""));
  if (!bodyEn.ok) return { ok: false, code: bodyEn.code };
  const excerptEnRaw = String(form.get("excerpt_en") ?? "").trim();
  let excerptEn = excerptEnRaw;
  if (excerptEn) {
    const checked = checkText(excerptEnRaw, DRAFT_LIMITS.excerpt);
    if (!checked.ok) return { ok: false, code: checked.code };
    excerptEn = checked.value;
  } else {
    excerptEn = excerptFromBody(bodyEn.value);
  }

  const titleFrRaw = String(form.get("title_fr") ?? "").trim();
  const bodyFrRaw = String(form.get("body_fr") ?? "");
  const excerptFrRaw = String(form.get("excerpt_fr") ?? "").trim();
  const frGiven = Boolean(titleFrRaw || bodyFrRaw.trim() || excerptFrRaw);

  // Was heute steht. Nur die Sprache, die der Owner geändert hat, gilt als Vorlage.
  const nowEn: Texts = existing?.en ?? { titleEn: "", titleFr: "", excerptEn: "", excerptFr: "", bodyEn: "", bodyFr: "" };
  const nowFr: Texts = existing?.fr ?? { titleEn: "", titleFr: "", excerptEn: "", excerptFr: "", bodyEn: "", bodyFr: "" };
  const enChanged = norm(titleEn.value) !== norm(nowEn.titleEn) || norm(bodyEn.value) !== norm(nowEn.bodyEn)
    || norm(excerptEn) !== norm(nowEn.excerptEn);
  const frChanged = frGiven && (norm(titleFrRaw) !== norm(nowFr.titleEn) || norm(bodyFrRaw) !== norm(nowFr.bodyEn)
    || norm(excerptFrRaw) !== norm(nowFr.excerptEn));

  let titleFr = titleFrRaw;
  let bodyFr = bodyFrRaw;
  let excerptFr = excerptFrRaw;
  let code: "saved" | "translated" | "notranslation" = "saved";

  if (frGiven) {
    if (titleFr) {
      const checked = checkText(titleFr, DRAFT_LIMITS.title);
      if (!checked.ok) return { ok: false, code: checked.code };
      titleFr = checked.value;
    } else {
      titleFr = titleEn.value;
    }
    if (bodyFr.trim()) {
      const checked = checkBody(bodyFr);
      if (!checked.ok) return { ok: false, code: checked.code };
      bodyFr = checked.value;
    } else {
      bodyFr = bodyEn.value;
    }
    if (excerptFr) {
      const checked = checkText(excerptFr, DRAFT_LIMITS.excerpt);
      if (!checked.ok) return { ok: false, code: checked.code };
      excerptFr = checked.value;
    } else {
      excerptFr = excerptFromBody(bodyFr);
    }
  }

  // Nur eine Sprache geändert (oder neu, nur Englisch gegeben): die andere
  // wird automatisch übersetzt, wie bei den Texten unter /site.
  const translateFrom: SiteLang | null = enChanged && !frChanged ? "en" : !enChanged && frChanged ? "fr" : null;
  if (translateFrom) {
    const from = translateFrom;
    const to: SiteLang = from === "en" ? "fr" : "en";
    const srcTitle = from === "en" ? titleEn.value : titleFr;
    const srcBody = from === "en" ? bodyEn.value : bodyFr;
    const srcExcerpt = from === "en" ? excerptEn : excerptFr;
    const tTitle = await translateText(srcTitle, from, to);
    const tExcerpt = await translateText(srcExcerpt, from, to);
    const tBody = await translateBody(srcBody, from, to);
    if (tTitle && tExcerpt && tBody.translated) {
      code = "translated";
      if (to === "fr") {
        titleFr = tTitle;
        excerptFr = tExcerpt;
        bodyFr = tBody.body;
      } else {
        // Französisch geändert, Englisch übersetzt (nur beim Bearbeiten).
        return {
          ok: true,
          texts: { titleEn: tTitle, titleFr, excerptEn: tExcerpt, excerptFr, bodyEn: tBody.body, bodyFr },
          code,
        };
      }
    } else {
      // Die andere Sprache bleibt, wie sie war (neu: Englisch als Platzhalter).
      // Der Beitrag geht dann nur als Entwurf raus, damit nichts Halbfertiges
      // öffentlich wird; der Owner ergänzt die Sprache über Bearbeiten.
      code = "notranslation";
      if (to === "fr") {
        if (!existing) {
          titleFr = titleEn.value;
          excerptFr = excerptEn;
          bodyFr = bodyEn.value;
        } else {
          titleFr = nowFr.titleEn;
          excerptFr = nowFr.excerptEn;
          bodyFr = nowFr.bodyEn;
        }
      } else {
        titleFr = nowFr.titleEn;
        excerptFr = nowFr.excerptEn;
        bodyFr = nowFr.bodyEn;
      }
    }
  }

  return { ok: true, texts: { titleEn: titleEn.value, titleFr, excerptEn, excerptFr, bodyEn: bodyEn.value, bodyFr }, code };
}

async function storeCover(form: FormData): Promise<{ ok: true; url: string | null } | { ok: false; code: string }> {
  const file = form.get("cover");
  if (!file || typeof file === "string" || file.size === 0) return { ok: true, url: null };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, code: "size" };
  const buf = Buffer.from(await file.arrayBuffer());
  const type = detectImage(buf);
  if (!type) return { ok: false, code: "type" };
  const brand = loadTenant(tenantIdFrom());
  const stored = await db()`insert into media_assets (content_type, bytes) values (${type}, ${buf}) returning id`;
  return { ok: true, url: `${brand.siteUrl}/media/${stored[0].id}` };
}

export async function savePost(form: FormData) {
  const user = await owner();
  const action = String(form.get("action") ?? "");
  if (action !== "publish" && action !== "draft") back("unknown");
  const editSlug = String(form.get("slug") ?? "").trim() || null;
  if (editSlug && !/^[a-z0-9-]{1,80}$/.test(editSlug)) back("unknown");

  const cfg = loadSocialConfig(tenantIdFrom());
  const category = String(form.get("category") ?? "");
  if (!cfg.categories.some((c) => c.slug === category)) back("unknown");
  const serviceRaw = String(form.get("service") ?? "");
  const serviceSlug = serviceRaw === "" ? null
    : servicesOf().some((s) => s.slug === serviceRaw) ? serviceRaw : null;
  if (serviceRaw !== "" && serviceSlug === null) back("unknown");

  let existing: { en: Texts; fr: Texts } | null = null;
  let existingCover: string | null = null;
  let existingStatus = "draft";
  if (editSlug) {
    const rows = await blogPostBySlug(editSlug);
    if (!rows.length) back("unknown");
    const en = rows.find((r) => r.lang === "en");
    const fr = rows.find((r) => r.lang === "fr");
    if (!en || !fr) back("unknown");
    existing = {
      en: { titleEn: en.title, titleFr: "", excerptEn: en.excerpt, excerptFr: "", bodyEn: en.bodyMd, bodyFr: "" },
      fr: { titleEn: fr.title, titleFr: "", excerptEn: fr.excerpt, excerptFr: "", bodyEn: fr.bodyMd, bodyFr: "" },
    };
    existingCover = en.coverImageUrl;
    existingStatus = en.status;
  }

  const completed = await completeTexts(form, existing);
  if (!completed.ok) back(completed.code, editSlug ?? undefined);
  const cover = await storeCover(form);
  if (!cover.ok) back(cover.code, editSlug ?? undefined);

  // Schlägt die Übersetzung fehl, geht ein neuer Beitrag nur als Entwurf raus.
  let status: "draft" | "published" = action === "publish" ? "published" : "draft";
  if (completed.code === "notranslation" && !editSlug) status = "draft";
  if (completed.code === "notranslation" && editSlug && existingStatus !== "published") status = "draft";

  const input: BlogPostInput = {
    titleEn: completed.texts.titleEn,
    titleFr: completed.texts.titleFr,
    excerptEn: completed.texts.excerptEn,
    excerptFr: completed.texts.excerptFr,
    bodyEn: completed.texts.bodyEn,
    bodyFr: completed.texts.bodyFr,
    categorySlug: category,
    serviceSlug,
    coverImageUrl: cover.url ?? existingCover,
    authorName: user.name,
    status,
  };

  if (editSlug) {
    const res = await updateBlogPost(editSlug, input);
    if (!res.ok) back(res.code, editSlug);
    await audit(user.id, "blog_updated", editSlug);
    back(completed.code, editSlug);
  }
  const res = await createBlogPost(input);
  if (!res.ok) back(res.code);
  await audit(user.id, "blog_created", res.slug);
  back(completed.code);
}

export async function publishPost(form: FormData) {
  const user = await owner();
  const slug = String(form.get("slug") ?? "");
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) back("unknown");
  const rows = await blogPostBySlug(slug);
  if (!rows.length || rows[0].status === "published") back("state");
  const changed = await setBlogStatus(slug, "published");
  if (!changed) back("state");
  await audit(user.id, "blog_published", slug);
  back("published");
}

export async function archivePost(form: FormData) {
  const user = await owner();
  const slug = String(form.get("slug") ?? "");
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) back("unknown");
  const rows = await blogPostBySlug(slug);
  if (!rows.length || rows[0].status !== "published") back("state");
  const changed = await setBlogStatus(slug, "archived");
  if (!changed) back("state");
  await audit(user.id, "blog_archived", slug);
  back("archived");
}

export async function restorePost(form: FormData) {
  const user = await owner();
  const slug = String(form.get("slug") ?? "");
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) back("unknown");
  const rows = await blogPostBySlug(slug);
  if (!rows.length || rows[0].status !== "archived") back("state");
  const changed = await setBlogStatus(slug, "published");
  if (!changed) back("state");
  await audit(user.id, "blog_restored", slug);
  back("restored");
}
