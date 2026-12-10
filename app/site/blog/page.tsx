import { redirect } from "next/navigation";
import Shell from "@/components/Shell";
import { currentUser } from "@/lib/session";
import { loadSocialConfig } from "@/lib/social-config";
import { tenantIdFrom } from "@/lib/tenant";
import { blogPostBySlug, listBlogAdmin, servicesOf } from "@/lib/blog-admin";
import { archivePost, publishPost, restorePost, savePost } from "./actions";

export const dynamic = "force-dynamic";

const COPY = {
  en: {
    h: "Blog posts",
    lead: "Add a new post, publish a draft or archive a published post. Archived posts disappear from the blog but can be restored.",
    back: "Back to website",
    new: "New post",
    edit: "Edit post",
    title: "Title",
    excerpt: "Short description (optional)",
    body: "Text (Markdown: paragraphs, ## headings, lists, **bold**, links)",
    category: "Category",
    service: "Matching offer in the text",
    serviceNone: "No offer in the text",
    serviceHint: "The offer appears as a card in the middle of the article, in both languages.",
    cover: "Cover picture (JPG, PNG or WebP, max 3.5 MB, same for EN and FR)",
    coverNow: "Current cover",
    en: "English",
    fr: "French",
    frHint: "Leave French empty and it is translated automatically.",
    publish: "Publish",
    draft: "Save as draft",
    save: "Save",
    cancel: "Cancel",
    status: "Status",
    author: "Author",
    when: "Published",
    archive: "Archive",
    restore: "Restore",
    editBtn: "Edit",
    empty: "No posts yet.",
    ok: "Saved.",
    translated: "Saved. The other language was translated automatically, please check it.",
    notranslation: "Saved as draft: the other language could not be translated. Please fill it in yourself (Edit).",
    published: "Published.",
    archived: "Archived.",
    restored: "Restored and published.",
    state: "Nothing changed: the post already has that status.",
    err: "Not saved: ",
    codes: {
      empty: "a text is empty", long: "a text is too long", chars: "a text has unsupported characters",
      type: "the file is not a JPG, PNG or WebP picture", size: "the file is larger than 3.5 MB",
      unknown: "this post does not exist", state: "the post already has that status",
    } as Record<string, string>,
    statuses: { draft: "Draft", published: "Published", archived: "Archived" } as Record<string, string>,
  },
  fr: {
    h: "Articles de blog",
    lead: "Ajoutez un article, publiez un brouillon ou archivez un article publié. Les articles archivés disparaissent du blog mais peuvent être restaurés.",
    back: "Retour au site web",
    new: "Nouvel article",
    edit: "Modifier l'article",
    title: "Titre",
    excerpt: "Description courte (facultatif)",
    body: "Texte (Markdown : paragraphes, titres ##, listes, **gras**, liens)",
    category: "Catégorie",
    service: "Offre assortie dans le texte",
    serviceNone: "Aucune offre dans le texte",
    serviceHint: "L'offre apparaît sous forme de carte au milieu de l'article, dans les deux langues.",
    cover: "Image de couverture (JPG, PNG ou WebP, 3,5 Mo max., la même pour EN et FR)",
    coverNow: "Couverture actuelle",
    en: "Anglais",
    fr: "Français",
    frHint: "Laissez le français vide, il sera traduit automatiquement.",
    publish: "Publier",
    draft: "Enregistrer comme brouillon",
    save: "Enregistrer",
    cancel: "Annuler",
    status: "Statut",
    author: "Auteur",
    when: "Publié",
    archive: "Archiver",
    restore: "Restaurer",
    editBtn: "Modifier",
    empty: "Aucun article pour le moment.",
    ok: "Enregistré.",
    translated: "Enregistré. L'autre langue a été traduite automatiquement, merci de la relire.",
    notranslation: "Enregistré comme brouillon : l'autre langue n'a pas pu être traduite. Merci de la compléter (Modifier).",
    published: "Publié.",
    archived: "Archivé.",
    restored: "Restauré et publié.",
    state: "Rien n'a changé : l'article a déjà ce statut.",
    err: "Non enregistré : ",
    codes: {
      empty: "un texte est vide", long: "un texte est trop long", chars: "un texte contient des caractères non pris en charge",
      type: "le fichier n'est pas une image JPG, PNG ou WebP", size: "le fichier dépasse 3,5 Mo",
      unknown: "cet article n'existe pas", state: "l'article a déjà ce statut",
    } as Record<string, string>,
    statuses: { draft: "Brouillon", published: "Publié", archived: "Archivé" } as Record<string, string>,
  },
} as const;

export default async function BlogAdminPage({ searchParams }: { searchParams: Promise<{ m?: string; edit?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== "owner") redirect("/dashboard");
  const lang = user.lang === "en" ? "en" : "fr";
  const copy = COPY[lang];
  const query = await searchParams;
  const message = query.m ?? "";
  const editSlug = query.edit && /^[a-z0-9-]{1,80}$/.test(query.edit) ? query.edit : null;

  const cfg = loadSocialConfig(tenantIdFrom());
  const services = servicesOf();
  const rows = await listBlogAdmin();
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = groups.get(row.slug) ?? [];
    list.push(row);
    groups.set(row.slug, list);
  }

  let editRows: Awaited<ReturnType<typeof blogPostBySlug>> | null = null;
  if (editSlug) {
    editRows = await blogPostBySlug(editSlug);
    if (!editRows.length) redirect("/site/blog?m=unknown");
  }
  const editEn = editRows?.find((r) => r.lang === "en") ?? null;
  const editFr = editRows?.find((r) => r.lang === "fr") ?? null;

  const msg = message === "saved" ? copy.ok
    : message === "translated" ? copy.translated
    : message === "notranslation" ? copy.notranslation
    : message === "published" ? copy.published
    : message === "archived" ? copy.archived
    : message === "restored" ? copy.restored
    : message === "state" ? copy.state
    : message ? `${copy.err}${copy.codes[message] ?? message}` : "";

  return (
    <Shell user={user} active="site">
      <h1>{copy.h}</h1>
      <p className="muted">{copy.lead}</p>
      <p><a href="/site">{copy.back}</a></p>
      {msg ? <p className={["saved", "translated", "published", "archived", "restored", "state"].includes(message) ? "muted" : "error"} role="status">{msg}</p> : null}

      <h2>{editSlug ? copy.edit : copy.new}</h2>
      <form action={savePost} className="card" encType="multipart/form-data">
        {editSlug ? <input type="hidden" name="slug" value={editSlug} /> : null}
        <label>{copy.title} ({copy.en})<input type="text" name="title_en" maxLength={180} defaultValue={editEn?.title ?? ""} required /></label>
        <label>{copy.title} ({copy.fr})<input type="text" name="title_fr" maxLength={180} defaultValue={editFr?.title ?? ""} /></label>
        <label>{copy.excerpt} ({copy.en})<textarea name="excerpt_en" rows={2} maxLength={400} defaultValue={editEn?.excerpt ?? ""} /></label>
        <label>{copy.excerpt} ({copy.fr})<textarea name="excerpt_fr" rows={2} maxLength={400} defaultValue={editFr?.excerpt ?? ""} /></label>
        <label>{copy.body} ({copy.en})<textarea name="body_en" rows={10} maxLength={12000} defaultValue={editEn?.bodyMd ?? ""} required /></label>
        <label>{copy.body} ({copy.fr})<textarea name="body_fr" rows={10} maxLength={12000} defaultValue={editFr?.bodyMd ?? ""} /></label>
        <p className="muted small">{copy.frHint}</p>
        <label>{copy.category}
          <select name="category" defaultValue={editEn?.categorySlug ?? cfg.categories[0].slug}>
            {cfg.categories.map((c) => <option key={c.slug} value={c.slug}>{lang === "fr" ? c.fr : c.en}</option>)}
          </select>
        </label>
        <label>{copy.service}
          <select name="service" defaultValue={editEn?.serviceSlug ?? ""}>
            <option value="">{copy.serviceNone}</option>
            {services.map((s) => <option key={s.slug} value={s.slug}>{lang === "fr" ? s.nameFr : s.nameEn}</option>)}
          </select>
        </label>
        <p className="muted small">{copy.serviceHint}</p>
        {editEn?.coverImageUrl ? (
          <p>{copy.coverNow}: <br />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={editEn.coverImageUrl} alt="" style={{ maxWidth: "100%", maxHeight: 180, borderRadius: 8 }} />
          </p>
        ) : null}
        <label>{copy.cover}<input type="file" name="cover" accept="image/jpeg,image/png,image/webp" /></label>
        <p className="inline">
          <button type="submit" name="action" value="publish">{editSlug ? copy.save : copy.publish}</button>
          <button type="submit" name="action" value="draft" className="secondary">{copy.draft}</button>
          {editSlug ? <a href="/site/blog" className="btn secondary">{copy.cancel}</a> : null}
        </p>
      </form>

      <h2>{copy.h}</h2>
      {groups.size === 0 ? <p className="muted">{copy.empty}</p> : (
        <table>
          <thead><tr><th>{copy.title}</th><th>{copy.status}</th><th>{copy.author}</th><th></th></tr></thead>
          <tbody>
            {[...groups.entries()].map(([slug, items]) => {
              const first = items[0];
              const status = first.status;
              return (
                <tr key={slug}>
                  <td>{first.title}<div className="muted small">{items.map((i) => i.lang).join(" · ")} · {slug}</div></td>
                  <td>{copy.statuses[status] ?? status}</td>
                  <td>{first.authorName}</td>
                  <td>
                    <div className="inline">
                      <a href={`/site/blog?edit=${slug}`} className="btn secondary">{copy.editBtn}</a>
                      {status === "draft" ? (
                        <form action={publishPost}><input type="hidden" name="slug" value={slug} /><button type="submit">{copy.publish}</button></form>
                      ) : null}
                      {status === "published" ? (
                        <form action={archivePost}><input type="hidden" name="slug" value={slug} /><button type="submit" className="danger">{copy.archive}</button></form>
                      ) : null}
                      {status === "archived" ? (
                        <form action={restorePost}><input type="hidden" name="slug" value={slug} /><button type="submit">{copy.restore}</button></form>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Shell>
  );
}
