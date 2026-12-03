import { db } from "@/lib/db";
import { loadSocialConfig } from "@/lib/social-config";
import { tenantIdFrom } from "@/lib/tenant";
import { currentUser } from "@/lib/session";
import { redirect } from "next/navigation";
import Shell from "@/components/Shell";
import { blockArticle, blockPost, createTopic, retryArticle, retryPost, retryTopic } from "./actions";

export const dynamic = "force-dynamic";

const VIEW = new Set(["owner", "director", "marketer"]);

const COPY = {
  en: {
    h: "Content", lead: "Generated posts pass a fail-closed gate and can then be published automatically. Nothing here sends a post by itself.",
    topics: "Topics", title: "Title", brief: "Brief", category: "Category", add: "Add topic",
    blog: "Blog", social: "Social posts", status: "Status", author: "Author", when: "Time", reasons: "Gate",
    block: "Block", retry: "Retry", none: "No entries.", ok: "Done.", err: "Not saved: ",
    reopen: "Queue again", unpublish: "Unpublish",
  },
  fr: {
    h: "Contenus", lead: "Les textes générés passent un contrôle qui refuse en cas de doute, puis peuvent être publiés automatiquement. Cette page n'envoie rien toute seule.",
    topics: "Sujets", title: "Titre", brief: "Résumé", category: "Catégorie", add: "Ajouter le sujet",
    blog: "Blog", social: "Publications", status: "Statut", author: "Auteur", when: "Heure", reasons: "Contrôle",
    block: "Bloquer", retry: "Réessayer", none: "Aucune entrée.", ok: "Fait.", err: "Non enregistré : ",
    reopen: "Remettre en file", unpublish: "Retirer",
  },
} as const;

const REASONS: Record<string, { en: string; fr: string }> = {
  platform: { en: "unknown platform", fr: "plateforme inconnue" },
  language: { en: "language", fr: "langue" },
  empty: { en: "empty", fr: "vide" },
  thin: { en: "too short", fr: "trop court" },
  notice: { en: "AI notice missing", fr: "mention IA manquante" },
  length: { en: "too long", fr: "trop long" },
  hashtags: { en: "too many hashtags", fr: "trop de hashtags" },
  "link-policy": { en: "link policy", fr: "règle de lien" },
  "link-blocked": { en: "link not allowed", fr: "lien interdit" },
  "link-offsite": { en: "link outside the site", fr: "lien hors site" },
  "link-unsafe": { en: "unsafe link", fr: "lien non sûr" },
  price: { en: "price mention", fr: "mention de prix" },
  medical: { en: "medical or healing claim", fr: "allégation médicale" },
  banned: { en: "banned word", fr: "mot interdit" },
  duplicate: { en: "duplicate", fr: "doublon" },
  title: { en: "title too long", fr: "titre trop long" },
  blocked: { en: "blocked by an admin", fr: "bloqué par un admin" },
};

function reasons(value: unknown, lang: "en" | "fr"): string {
  if (!value || typeof value !== "object") return "";
  const row = value as { ok?: boolean; reasons?: unknown };
  if (row.ok) return lang === "fr" ? "passé" : "passed";
  if (!Array.isArray(row.reasons)) return "";
  return row.reasons.map((code) => REASONS[String(code)]?.[lang] ?? String(code)).join(", ");
}

function when(value: unknown, lang: "en" | "fr"): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin",
  }).format(date);
}

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!VIEW.has(user.role)) redirect("/dashboard");
  const lang = user.lang === "en" ? "en" : "fr";
  const copy = COPY[lang];
  const owner = user.role === "owner";
  const message = (await searchParams).m ?? "";
  const cfg = loadSocialConfig(tenantIdFrom());
  const sql = db();
  const topics = await sql`select id, title, category_slug, status, note, created_at from content_topics order by created_at desc limit 20`;
  const posts = await sql`select id, slug, lang, title, status, author_name, author_role, gate_result, published_at, created_at
    from blog_posts order by created_at desc limit 40`;
  const social = await sql`select id, platform, lang, status, author_name, author_role, left(caption, 240) as caption,
      gate_result, error, scheduled_at, published_at, created_at
    from social_posts order by created_at desc limit 80`;
  const done = ["saved", "blocked", "gated", "rejected", "draft", "published"].includes(message);

  return (
    <Shell user={user} active="content">
      <h1>{copy.h}</h1>
      <p className="muted">{copy.lead}</p>
      {message ? <p className={done ? "muted" : "error"} role="status">{done ? copy.ok : `${copy.err}${message}`}</p> : null}

      <h2>{copy.topics}</h2>
      {owner ? (
        <form action={createTopic} className="card">
          <label htmlFor="topic-title">{copy.title}</label>
          <input id="topic-title" name="title" required minLength={8} maxLength={160} />
          <label htmlFor="topic-brief">{copy.brief}</label>
          <textarea id="topic-brief" name="brief" maxLength={500} />
          <label htmlFor="topic-category">{copy.category}</label>
          <select id="topic-category" name="category">
            {cfg.categories.map((category) => <option key={category.slug} value={category.slug}>{lang === "fr" ? category.fr : category.en}</option>)}
          </select>
          <p><button type="submit">{copy.add}</button></p>
        </form>
      ) : null}
      {topics.length === 0 ? <p className="muted">{copy.none}</p> : (
        <table>
          <thead><tr><th>{copy.title}</th><th>{copy.status}</th><th>{copy.when}</th><th></th></tr></thead>
          <tbody>
            {topics.map((topic) => (
              <tr key={topic.id}>
                <td>{topic.title}<div className="muted small">{topic.category_slug}{topic.note ? ` · ${topic.note}` : ""}</div></td>
                <td>{topic.status}</td>
                <td>{when(topic.created_at, lang)}</td>
                <td>{owner && topic.status === "error" ? (
                  <form action={retryTopic}><input type="hidden" name="id" value={topic.id} /><button className="secondary" type="submit">{copy.reopen}</button></form>
                ) : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>{copy.blog}</h2>
      {posts.length === 0 ? <p className="muted">{copy.none}</p> : (
        <table>
          <thead><tr><th>{copy.title}</th><th>{copy.status}</th><th>{copy.author}</th><th>{copy.reasons}</th><th></th></tr></thead>
          <tbody>
            {posts.map((post) => (
              <tr key={post.id}>
                <td>{post.title}<div className="muted small">{post.lang} · {post.slug}</div></td>
                <td>{post.status}</td>
                <td>{post.author_name}{post.author_role ? <div className="muted small">{post.author_role}</div> : null}</td>
                <td>{reasons(post.gate_result, lang)}</td>
                <td>{owner ? (
                  <form action={post.status === "published" ? blockArticle : retryArticle}>
                    <input type="hidden" name="id" value={post.id} />
                    <button className={post.status === "published" ? "danger" : "secondary"} type="submit">
                      {post.status === "published" ? copy.unpublish : copy.retry}
                    </button>
                  </form>
                ) : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>{copy.social}</h2>
      {social.length === 0 ? <p className="muted">{copy.none}</p> : (
        <table>
          <thead><tr><th>{copy.status}</th><th>{copy.author}</th><th>{copy.reasons}</th><th>{copy.when}</th><th></th></tr></thead>
          <tbody>
            {social.map((post) => (
              <tr key={post.id}>
                <td>{post.platform} · {post.lang}<div className="muted small">{post.status}{post.error ? ` · ${post.error}` : ""}</div></td>
                <td>{post.author_name}{post.author_role ? <div className="muted small">{post.author_role}</div> : null}</td>
                <td>{reasons(post.gate_result, lang)}<div className="muted small">{post.caption}</div></td>
                <td>{when(post.scheduled_at || post.published_at || post.created_at, lang)}</td>
                <td>{owner && post.status !== "published" ? (
                  <div className="inline">
                    {post.status !== "blocked" ? (
                      <form action={blockPost}><input type="hidden" name="id" value={post.id} /><button className="danger" type="submit">{copy.block}</button></form>
                    ) : null}
                    <form action={retryPost}><input type="hidden" name="id" value={post.id} /><button className="secondary" type="submit">{copy.retry}</button></form>
                  </div>
                ) : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Shell>
  );
}
