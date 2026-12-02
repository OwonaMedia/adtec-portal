import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { dateTime } from "@/lib/format";
import Shell from "@/components/Shell";
import { answerHandoff, closeHandoff, newLinkCode, saveKnowledge } from "./actions";

export const dynamic = "force-dynamic";

const L = {
  en: { h: "Chat assistant", link: "Link your chat", how: "To ask about your own project in Telegram or Messenger, create a one-time code here and send the chat: LINK <customer no.> <code>. The code is valid for 10 minutes.",
    create: "Create code", cno: "Customer number", code: "Your code (shown once, valid 10 min)", handoffs: "Open questions from chats", close: "Close without reply", answer: "Reply (sent to the chat)", send: "Send", none: "None.",
    kb: "Knowledge base (products, services, FAQ)", title: "Title", kw: "Keywords (space separated)", body: "Answer text", kind: "Type", lang: "Language", save: "Save", active: "Active",
    newe: "New entry", msg: { saved: "Saved.", limit: "Too many requests.", error: "Error.", invalid: "Please fill in all fields." } },
  fr: { h: "Assistant de chat", link: "Lier votre chat", how: "Pour poser des questions sur votre projet dans Telegram ou Messenger, créez ici un code unique et envoyez dans le chat : LINK <n° client> <code>. Le code est valable 10 minutes.",
    create: "Créer un code", cno: "Numéro client", code: "Votre code (affiché une fois, valable 10 min)", handoffs: "Questions ouvertes des chats", close: "Clôturer sans réponse", answer: "Réponse (envoyée dans la discussion)", send: "Envoyer", none: "Aucune.",
    kb: "Base de connaissances (produits, services, FAQ)", title: "Titre", kw: "Mots-clés (séparés par des espaces)", body: "Texte de la réponse", kind: "Type", lang: "Langue", save: "Enregistrer", active: "Actif",
    newe: "Nouvelle entrée", msg: { saved: "Enregistré.", limit: "Trop de demandes.", error: "Erreur.", invalid: "Veuillez remplir tous les champs." } },
} as const;

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const user = await requireUser("overview");
  const T = L[user.lang];
  const m = (await searchParams).m ?? "";
  const sql = db();
  const staff = levelFor(user.role, "codes") >= 2;
  const owner = user.role === "owner";
  const cno = (await sql`select customer_no from users where id = ${user.id}`)[0]?.customer_no as string | undefined;
  const code = (await cookies()).get("elcon_lc")?.value;
  const handoffs = staff ? await sql`select id, channel, question, created_at from handoffs where status = 'open' order by created_at limit 50` : [];
  const kb = staff ? await sql`select * from knowledge order by kind, title` : [];
  const msg = (T.msg as Record<string, string>)[m];

  return (
    <Shell user={user} active="chat">
      <h1>{T.h}</h1>
      {msg && <p className="muted" role="status">{msg}</p>}
      <div className="card">
        <h2>{T.link}</h2>
        <p>{T.how}</p>
        <p>{T.cno}: <strong>{cno ?? "—"}</strong></p>
        {code && <p>{T.code}: <strong style={{ fontSize: "1.4em", letterSpacing: "0.1em" }}>{code}</strong></p>}
        <form action={newLinkCode}><button>{T.create}</button></form>
      </div>

      {staff && (
        <>
          <h2>{T.handoffs}</h2>
          {handoffs.length === 0 ? <p className="muted">{T.none}</p> : handoffs.map((h) => (
            <div className="card" key={h.id}>
              <div className="muted small">{h.channel} · {dateTime(h.created_at, user.lang)}</div>
              <p>{h.question}</p>
              <form action={answerHandoff}><input type="hidden" name="id" value={h.id} /><input name="answer" placeholder={T.answer} required maxLength={1000} size={50} /> <button>{T.send}</button></form>
              <form action={closeHandoff}><input type="hidden" name="id" value={h.id} /><button>{T.close}</button></form>
            </div>
          ))}
          <h2>{T.kb}</h2>
          {[...kb, null].map((e) => (!e && !owner ? null : (
            <div className="card" key={e?.id ?? "new"}>
              {owner ? (
                <form action={saveKnowledge}>
                  {e && <input type="hidden" name="id" value={e.id} />}
                  <strong>{e ? e.title : T.newe}</strong>
                  <div className="grid2">
                    <label>{T.kind}<select name="kind" defaultValue={e?.kind ?? "faq"}><option>faq</option><option>product</option><option>service</option></select></label>
                    <label>{T.lang}<select name="lang" defaultValue={e?.lang ?? "en"}><option>en</option><option>fr</option></select></label>
                  </div>
                  <label>{T.title}<input name="title" defaultValue={e?.title ?? ""} required maxLength={120} /></label>
                  <label>{T.kw}<input name="keywords" defaultValue={e?.keywords ?? ""} maxLength={300} /></label>
                  <label>{T.body}<textarea name="body" defaultValue={e?.body ?? ""} required maxLength={1500} rows={4} /></label>
                  {e && <label><input type="checkbox" name="active" defaultChecked={e.active} /> {T.active}</label>}
                  <p><button>{T.save}</button></p>
                </form>
              ) : (
                <><strong>{e!.title}</strong> <span className="muted small">{e!.kind} · {e!.lang}{e!.active ? "" : " · off"}</span><p>{e!.body}</p></>
              )}
            </div>
          )))}
        </>
      )}
    </Shell>
  );
}
