import { redirect } from "next/navigation";
import Shell from "@/components/Shell";
import { currentUser } from "@/lib/session";
import { loadOverrides, slotsOf } from "@/lib/site-content";
import { SITE_PAGES, effectiveValues, isSitePage, MAX_TEXT, type SitePage } from "@/lib/site-content-core";
import { resetSlot, saveImage, saveText } from "./actions";

export const dynamic = "force-dynamic";

const COPY = {
  en: {
    h: "Website", lead: "Change the texts and pictures of the public pages. A change is live within about a minute.",
    pages: { index: "Home", services: "Services", portfolio: "Projects", faq: "FAQ", about: "About", contact: "Contact" },
    meta: "Page title and description (search results)", texts: "Texts", images: "Pictures",
    title: "Page title", description: "Page description", en: "English", fr: "French", alt: "Picture description (alt text)",
    file: "New picture (JPG, PNG or WebP, max 3.5 MB)", save: "Save", reset: "Back to original", changed: "Changed",
    translateHint: "Change one language and save: the other language is translated automatically. Change both to keep your own wording.",
    ok: "Saved.", translated: "Saved. The other language was translated automatically, please check it.",
    notranslation: "Saved, but the other language could not be translated and stays as it was. Please edit it yourself.",
    unchangedMsg: "Nothing was changed.", resetDone: "Restored the original.", err: "Not saved: ",
    codes: {
      empty: "the text is empty", long: "the text is too long", chars: "the text has unsupported characters",
      type: "the file is not a JPG, PNG or WebP picture", size: "the file is larger than 3.5 MB",
      unknown: "this field does not exist on the page", nothing: "choose a picture or write a description",
    } as Record<string, string>,
    note: "Legal notice, privacy pages and blog posts are not edited here.",
  },
  fr: {
    h: "Site web", lead: "Modifiez les textes et les images des pages publiques. Une modification est en ligne en une minute environ.",
    pages: { index: "Accueil", services: "Services", portfolio: "Projets", faq: "FAQ", about: "À propos", contact: "Contact" },
    meta: "Titre et description de la page (moteurs de recherche)", texts: "Textes", images: "Images",
    title: "Titre de la page", description: "Description de la page", en: "Anglais", fr: "Français", alt: "Description de l'image (texte alternatif)",
    file: "Nouvelle image (JPG, PNG ou WebP, 3,5 Mo max.)", save: "Enregistrer", reset: "Revenir à l'original", changed: "Modifié",
    translateHint: "Modifiez une langue puis enregistrez : l'autre langue est traduite automatiquement. Modifiez les deux pour garder vos propres mots.",
    ok: "Enregistré.", translated: "Enregistré. L'autre langue a été traduite automatiquement, merci de la relire.",
    notranslation: "Enregistré, mais l'autre langue n'a pas pu être traduite et reste inchangée. Merci de la modifier vous-même.",
    unchangedMsg: "Rien n'a été modifié.", resetDone: "Original rétabli.", err: "Non enregistré : ",
    codes: {
      empty: "le texte est vide", long: "le texte est trop long", chars: "le texte contient des caractères non pris en charge",
      type: "le fichier n'est pas une image JPG, PNG ou WebP", size: "le fichier dépasse 3,5 Mo",
      unknown: "ce champ n'existe pas sur la page", nothing: "choisissez une image ou écrivez une description",
    } as Record<string, string>,
    note: "Les mentions légales, la protection des données et les articles de blog ne se modifient pas ici.",
  },
} as const;

// Originalbilder liegen relativ zur Seite (assets/...) oder absolut (https://...).
const previewSrc = (src: string) => (/^(https:|\/)/.test(src) ? src : `/${src}`);

export default async function SitePage({ searchParams }: { searchParams: Promise<{ page?: string; m?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== "owner") redirect("/dashboard");
  const lang = user.lang === "en" ? "en" : "fr";
  const copy = COPY[lang];
  const query = await searchParams;
  const page: SitePage = query.page && isSitePage(query.page) ? query.page : "index";
  const message = query.m ?? "";

  const slots = slotsOf(page);
  const overrides = await loadOverrides(page);
  const now = effectiveValues(slots, overrides);
  const changed = new Set(overrides.map((o) => o.slot));
  const meta = slots.filter((s) => s.kind === "meta");
  const texts = slots.filter((s) => s.kind === "text");
  const images = slots.filter((s) => s.kind === "image");

  const resetButton = (slot: string) => changed.has(slot) ? (
    <form action={resetSlot} className="inline">
      <input type="hidden" name="page" value={page} /><input type="hidden" name="slot" value={slot} />
      <button className="secondary">{copy.reset}</button>
    </form>
  ) : null;

  return (
    <Shell user={user} active="site">
      <h1>{copy.h}</h1>
      <p className="muted">{copy.lead}</p>
      <p className="inline">
        {SITE_PAGES.map((p) => (
          <a key={p} href={`/site?page=${p}`} aria-current={p === page ? "page" : undefined}>{p === page ? <strong>{copy.pages[p]}</strong> : copy.pages[p]}</a>
        ))}
      </p>
      {message ? (
        <p className={["saved", "reset", "translated", "unchanged"].includes(message) ? "muted" : "error"} role="status">
          {message === "saved" ? copy.ok : message === "translated" ? copy.translated : message === "notranslation" ? copy.notranslation
            : message === "unchanged" ? copy.unchangedMsg : message === "reset" ? copy.resetDone : `${copy.err}${copy.codes[message] ?? message}`}
        </p>
      ) : null}
      <p className="muted small">{copy.note}</p>
      <p className="muted small">{copy.translateHint}</p>

      {meta.length > 0 && <h2>{copy.meta}</h2>}
      {meta.map((s) => s.kind === "meta" && (
        <form key={s.slot} id={s.slot} action={saveText} className="card">
          <input type="hidden" name="page" value={page} /><input type="hidden" name="slot" value={s.slot} />
          <label>{s.slot === "m_title" ? copy.title : copy.description} (EN)
            <textarea name="en" rows={s.slot === "m_title" ? 2 : 3} maxLength={MAX_TEXT} defaultValue={now.meta[s.slot]} required />
          </label>
          <p className="inline"><button>{copy.save}</button>{changed.has(s.slot) ? <span className="muted small">{copy.changed}</span> : null}</p>
          {resetButton(s.slot)}
        </form>
      ))}

      {images.length > 0 && <h2>{copy.images}</h2>}
      {images.map((s) => s.kind === "image" && (
        <form key={s.slot} id={s.slot} action={saveImage} className="card" encType="multipart/form-data">
          <input type="hidden" name="page" value={page} /><input type="hidden" name="slot" value={s.slot} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewSrc(now.image[s.slot].src)} alt={now.image[s.slot].alt} style={{ maxWidth: "100%", maxHeight: 180, borderRadius: 8 }} />
          <label>{copy.file}<input type="file" name="file" accept="image/jpeg,image/png,image/webp" /></label>
          <label>{copy.alt}<input type="text" name="alt" maxLength={300} defaultValue={now.image[s.slot].alt} /></label>
          <p className="inline"><button>{copy.save}</button>{changed.has(s.slot) ? <span className="muted small">{copy.changed}</span> : null}</p>
          {resetButton(s.slot)}
        </form>
      ))}

      {texts.length > 0 && <h2>{copy.texts}</h2>}
      {texts.map((s) => s.kind === "text" && (
        <form key={s.slot} id={s.slot} action={saveText} className="card">
          <input type="hidden" name="page" value={page} /><input type="hidden" name="slot" value={s.slot} />
          <label>{copy.en}<textarea name="en" rows={2} maxLength={MAX_TEXT} defaultValue={now.text[s.slot].en} required /></label>
          <label>{copy.fr}<textarea name="fr" rows={2} maxLength={MAX_TEXT} defaultValue={now.text[s.slot].fr} required /></label>
          <p className="inline"><button>{copy.save}</button>{changed.has(s.slot) ? <span className="muted small">{copy.changed}</span> : null}</p>
          {resetButton(s.slot)}
        </form>
      ))}
    </Shell>
  );
}
