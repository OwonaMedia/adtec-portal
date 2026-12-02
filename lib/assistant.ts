import { createHash, randomInt } from "node:crypto";
import type { Sql } from "postgres";
import { levelFor } from "./roles";
import { isCustomerNo, matchKnowledge, parseCmd, permitReviewEnd, type ALang } from "./assistant-core";
import { audit, type Chan } from "./codes-service";

const h = (s: string) => createHash("sha256").update(s).digest("hex");
const LINK_TTL_MIN = 10;
const SESSION_MIN = 30;
const MAX_CODE_ATTEMPTS = 5;
const CHAT_FAILS = 5; // je Chat und 15 Minuten
const CUSTOMER_FAILS = 10; // je Kundennummer und Stunde

const TXT = {
  en: {
    help: "I can answer questions about our products and services — just ask. For your own project data, send: LINK <customer no.> <code> (get the code in the dashboard under Chat). Commands: PROJECT, PERMIT, INVOICES, APPOINTMENTS, DOCUMENTS, CONTACT, CODE, HUMAN, LOGOUT. STOP ends promotions, STOP ALL ends all messages.",
    linkHelp: "Log in to the dashboard, open “Chat”, and note your customer number and the 8-digit code (valid 10 minutes). Then send: LINK ADT-000000 12345678",
    linkFail: "That did not work. Check your customer number and code, or create a new code in the dashboard.",
    linkLocked: "Too many attempts. Please try again later.",
    linked: "You are linked. This stays active for 30 minutes of inactivity. Send LOGOUT to end it.",
    needLink: "For your own project data please link first. Send LINK to see how.",
    loggedOut: "You are logged out.",
    noMatch: "I do not have a reliable answer to that. Should I forward your question to an ADTEC staff member? Reply YES or NO. (Your question text will be passed on.)",
    forwarded: "Thank you. Your question was forwarded; ADTEC will get back to you.",
    cancelled: "OK, nothing was forwarded.",
    nothingPending: "Nothing to confirm. Send HELP to see what I can do.",
    tasksNone: "No open tasks.", docsNone: "No documents.",
    status: (o: number, d: number, b: number, k: number, docs: number) => `Tasks: ${o} open, ${d} in progress, ${b} blocked, ${k} done. Documents: ${docs}.`,
    noAccess: "Your role has no access to this information.",
  },
  fr: {
    help: "Je peux répondre à vos questions sur nos produits et services. Pour vos données de projet, envoyez : LINK <n° client> <code> (code dans le tableau de bord, rubrique Chat). Commandes : PROJET, PERMIS, FACTURES, RDV, DOCUMENTS, CONTACT, CODE, HUMAN, LOGOUT. STOP arrête les promotions, STOP TOUT arrête tous les messages.",
    linkHelp: "Connectez-vous au tableau de bord, ouvrez « Chat » et notez votre numéro client et le code à 8 chiffres (valable 10 minutes). Envoyez ensuite : LINK ADT-000000 12345678",
    linkFail: "Cela n'a pas fonctionné. Vérifiez le numéro client et le code, ou créez un nouveau code.",
    linkLocked: "Trop de tentatives. Réessayez plus tard.",
    linked: "Vous êtes connecté. La session reste active 30 minutes d'inactivité. Envoyez LOGOUT pour la fermer.",
    needLink: "Pour vos données de projet, connectez-vous d'abord. Envoyez LINK pour voir comment.",
    loggedOut: "Vous êtes déconnecté.",
    noMatch: "Je n'ai pas de réponse fiable. Dois-je transmettre votre question à un collaborateur ADTEC ? Répondez OUI ou NON. (Le texte de votre question sera transmis.)",
    forwarded: "Merci. Votre question a été transmise ; ADTEC vous répondra.",
    cancelled: "D'accord, rien n'a été transmis.",
    nothingPending: "Rien à confirmer. Envoyez AIDE pour voir ce que je peux faire.",
    tasksNone: "Aucune tâche ouverte.", docsNone: "Aucun document.",
    status: (o: number, d: number, b: number, k: number, docs: number) => `Tâches : ${o} ouvertes, ${d} en cours, ${b} bloquées, ${k} terminées. Documents : ${docs}.`,
    noAccess: "Votre rôle n'a pas accès à cette information.",
  },
} as const;

async function setPending(sql: Sql, channel: Chan, id: string, q: string) {
  await sql`insert into chat_pending (channel, chat_id, question) values (${channel}, ${id}, ${q})
    on conflict (channel, chat_id) do update set question = excluded.question, created_at = now()`;
}

export async function createLinkCode(sql: Sql, userId: string): Promise<{ code: string; customerNo: string } | null> {
  const u = await sql`select customer_no from users where id = ${userId} and active`;
  if (!u.length) return null;
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
  await sql`update link_codes set used_at = now() where user_id = ${userId} and used_at is null`;
  await sql`insert into link_codes (user_id, code_hash, expires_at)
    values (${userId}, ${h(code)}, now() + make_interval(mins => ${LINK_TTL_MIN}::int))`;
  await audit(sql, userId, "chat_link_code_created", null);
  return { code, customerNo: u[0].customer_no };
}

async function failed(sql: Sql, channel: Chan, id: string, customerNo: string | null) {
  await sql`insert into chat_attempts (channel, chat_id, customer_no) values (${channel}, ${id}, ${customerNo})`;
}

export type LinkResult = { ok: true } | { ok: false; error: "fail" | "locked" };

export async function link(sql: Sql, channel: Chan, id: string, customerNo: string, code: string): Promise<LinkResult> {
  const chat = await sql`select count(*)::int n from chat_attempts where channel = ${channel} and chat_id = ${id} and created_at > now() - interval '15 minutes'`;
  const cust = await sql`select count(*)::int n from chat_attempts where customer_no = ${customerNo} and created_at > now() - interval '1 hour'`;
  if (chat[0].n >= CHAT_FAILS || cust[0].n >= CUSTOMER_FAILS) return { ok: false, error: "locked" };
  return sql.begin(async (tx) => {
    const r = await tx`select l.id, l.user_id, l.code_hash, l.attempts from link_codes l join users u on u.id = l.user_id
      where u.customer_no = ${customerNo} and u.active and l.used_at is null and l.expires_at > now() and l.attempts < ${MAX_CODE_ATTEMPTS}
      order by l.created_at desc limit 1 for update of l`;
    if (!r.length || r[0].code_hash !== h(code)) {
      if (r.length) await tx`update link_codes set attempts = attempts + 1 where id = ${r[0].id}`;
      await failed(tx as unknown as Sql, channel, id, customerNo);
      return { ok: false, error: "fail" } as const;
    }
    await tx`update link_codes set used_at = now() where id = ${r[0].id}`;
    await tx`insert into chat_links (channel, chat_id, user_id, expires_at)
      values (${channel}, ${id}, ${r[0].user_id}, now() + make_interval(mins => ${SESSION_MIN}::int))
      on conflict (channel, chat_id) do update set user_id = excluded.user_id, linked_at = now(), expires_at = excluded.expires_at`;
    await audit(tx as unknown as Sql, "chat", "chat_linked", channel);
    return { ok: true } as const;
  });
}

// Aktive Sitzung verlaengern und Nutzer liefern.
async function session(sql: Sql, channel: Chan, id: string): Promise<{ id: string; role: string } | null> {
  const r = await sql`update chat_links c set expires_at = now() + make_interval(mins => ${SESSION_MIN}::int)
    from users u where c.channel = ${channel} and c.chat_id = ${id} and c.expires_at > now() and u.id = c.user_id and u.active
    returning u.id, u.role`;
  return r.length ? { id: r[0].id, role: r[0].role } : null;
}

// Kundenbezogene Antworten zeigen nie mehr als das Dashboard fuer dieselbe Rolle (levelFor).
async function status(sql: Sql, u: { id: string; role: string }, lang: ALang): Promise<string> {
  const T = TXT[lang];
  const canT = levelFor(u.role, "tasks") >= 1, canD = levelFor(u.role, "documents") >= 1;
  if (!canT && !canD) return T.noAccess;
  const own = u.role === "contractor";
  const c = canT ? await sql`select status, count(*)::int n from tasks
    where (${!own} or assignee_role = ${u.role} or assignee_user = ${u.id}) group by status` : [];
  const n = (s: string) => Number(c.find((x) => x.status === s)?.n ?? 0);
  const docs = canD ? await sql`select count(*)::int n from documents` : [{ n: 0 }];
  return T.status(n("open"), n("doing"), n("blocked"), n("done"), docs[0].n);
}

async function tasks(sql: Sql, u: { id: string; role: string }, lang: ALang): Promise<string> {
  const T = TXT[lang];
  if (levelFor(u.role, "tasks") < 1) return T.noAccess;
  const own = u.role === "contractor";
  const r = await sql`select title, status, due_date from tasks where status <> 'done'
    and (${!own} or assignee_role = ${u.role} or assignee_user = ${u.id}) order by due_date nulls last, created_at limit 5`;
  return r.length ? r.map((x) => `• ${x.title} [${x.status}]${x.due_date ? ` – ${new Date(x.due_date).toISOString().slice(0, 10)}` : ""}`).join("\n") : T.tasksNone;
}

async function documents(sql: Sql, u: { role: string }, lang: ALang): Promise<string> {
  const T = TXT[lang];
  if (levelFor(u.role, "documents") < 1) return T.noAccess;
  const r = await sql`select title, version from documents order by created_at desc limit 5`;
  return r.length ? r.map((x) => `• ${x.title}${x.version ? ` (${x.version})` : ""}`).join("\n") : T.docsNone;
}

const day = (d: unknown) => (d ? new Date(d as string).toISOString().slice(0, 10) : "");
const nf = (n: unknown) => `${Number(n).toLocaleString("en-US")} XAF`;
const PERMIT = {
  en: { head: "Building permit", who: { open: "not yet defined", el: "ADTEC Construction", client: "you" } as Record<string, string>, by: "Responsible", st: { not_started: "not started", preparing: "preparing documents", submitted: "submitted", notice_posted: "public notice posted", in_review: "in review", approved: "approved", refused: "refused" } as Record<string, string>,
    it: { application: "application", urban_cert: "certificate of urban planning", ownership: "proof of ownership", bill_of_works: "bill of works", site_plan: "site plan", execution_plans: "execution plans", drainage_plan: "drainage plan", structural_calc: "structural calculation", eia: "environmental assessment" } as Record<string, string>,
    state: { missing: "missing", ready: "ready", submitted: "submitted", not_needed: "not needed" } as Record<string, string>, sub: "Submitted", rec: "Receipt", appr: "Approved", rev: "Legal review period ends about (unverified, in practice often longer)", disc: "Information only, not legal advice." },
  fr: { head: "Permis de construire", who: { open: "pas encore défini", el: "ADTEC Construction", client: "vous" } as Record<string, string>, by: "Responsable", st: { not_started: "pas commencé", preparing: "préparation du dossier", submitted: "déposé", notice_posted: "affichage public fait", in_review: "en instruction", approved: "accordé", refused: "refusé" } as Record<string, string>,
    it: { application: "demande", urban_cert: "certificat d'urbanisme", ownership: "preuve de propriété", bill_of_works: "devis descriptif", site_plan: "plan de situation", execution_plans: "plans d'exécution", drainage_plan: "plan d'assainissement", structural_calc: "note de calcul", eia: "étude d'impact" } as Record<string, string>,
    state: { missing: "manquant", ready: "prêt", submitted: "déposé", not_needed: "non requis" } as Record<string, string>, sub: "Déposé", rec: "Récépissé", appr: "Accordé", rev: "Fin du délai légal d'instruction environ (non vérifié, souvent plus long en pratique)", disc: "Information uniquement, pas un conseil juridique." },
} as const;
const CT = {
  en: { none: "Nothing on file yet.", notClient: "These commands are for client accounts.", due: "due", of: "of", paid: "paid", contact: "Contact", code: "Code", exp: "expires", redeemed: "already redeemed", noPhone: "No phone number is linked to your account; ask ADTEC." },
  fr: { none: "Rien d'enregistré pour l'instant.", notClient: "Ces commandes sont réservées aux comptes clients.", due: "échéance", of: "sur", paid: "payé", contact: "Contact", code: "Code", exp: "expire", redeemed: "déjà utilisé", noPhone: "Aucun numéro n'est lié à votre compte ; contactez ADTEC." },
} as const;

// Kundenkonto-Daten: immer nur Zeilen mit user_id = eigene ID.
async function clientData(sql: Sql, u: { id: string; role: string }, cmd: string, lang: ALang): Promise<string> {
  const C = CT[lang];
  if (u.role !== "client") return C.notClient;
  if (cmd === "project") {
    const p = await sql`select id, name, status, progress_percent, note from client_projects where user_id = ${u.id} order by updated_at desc limit 3`;
    if (!p.length) return C.none;
    const out: string[] = [];
    for (const x of p) {
      const m = await sql`select title, due_date, done_at from client_milestones where project_id = ${x.id} order by due_date nulls last limit 8`;
      out.push(`${x.name} – ${x.status}${x.progress_percent !== null ? ` ${x.progress_percent}%` : ""}${x.note ? `\n${x.note}` : ""}${m.map((y) => `\n${y.done_at ? "✓" : "•"} ${y.title}${y.due_date ? ` (${day(y.due_date)})` : ""}`).join("")}`);
    }
    return out.join("\n\n");
  }
  if (cmd === "permit") {
    const P = PERMIT[lang];
    const p = (await sql`select responsible, status, submitted_on, receipt_ref, approved_on, note from client_permits where user_id = ${u.id}`)[0];
    if (!p) return C.none;
    const items = await sql`select item, state from client_permit_items where user_id = ${u.id} order by item`;
    const lines = [`${P.head}: ${P.st[p.status]}`, `${P.by}: ${P.who[p.responsible]}`];
    if (p.submitted_on) { lines.push(`${P.sub}: ${day(p.submitted_on)}`); if (!p.approved_on && p.status !== "refused") lines.push(`${P.rev}: ${permitReviewEnd(day(p.submitted_on))}`); }
    if (p.receipt_ref) lines.push(`${P.rec}: ${p.receipt_ref}`);
    if (p.approved_on) lines.push(`${P.appr}: ${day(p.approved_on)}`);
    for (const x of items) lines.push(`• ${P.it[x.item]}: ${P.state[x.state]}`);
    if (p.note) lines.push(p.note);
    lines.push(P.disc);
    return lines.join("\n");
  }
  if (cmd === "billing") {
    const b = await sql`select kind, number, amount_xaf, status, due_date, paid_xaf from client_billing where user_id = ${u.id} order by created_at desc limit 6`;
    return b.length ? b.map((x) => `• ${x.kind} ${x.number}: ${nf(x.amount_xaf)} [${x.status}]${Number(x.paid_xaf) > 0 ? ` ${C.paid} ${nf(x.paid_xaf)} ${C.of} ${nf(x.amount_xaf)}` : ""}${x.due_date ? ` ${C.due} ${day(x.due_date)}` : ""}`).join("\n") : C.none;
  }
  if (cmd === "appointments") {
    const a = await sql`select title, starts_at, place from client_appointments where user_id = ${u.id} and starts_at > now() order by starts_at limit 5`;
    return a.length ? a.map((x) => `• ${new Date(x.starts_at).toISOString().slice(0, 16).replace("T", " ")} UTC ${x.title}${x.place ? ` – ${x.place}` : ""}`).join("\n") : C.none;
  }
  if (cmd === "documents") {
    const d = await sql`select title, kind, url from client_docs where user_id = ${u.id} order by created_at desc limit 6`;
    return d.length ? d.map((x) => `• ${x.title} (${x.kind}): ${x.url}`).join("\n") : C.none;
  }
  if (cmd === "contact") {
    const c = await sql`select contact_name, contact_phone from client_projects where user_id = ${u.id} and contact_name is not null order by updated_at desc limit 1`;
    return c.length ? `${C.contact}: ${c[0].contact_name} ${c[0].contact_phone ?? ""}` : C.none;
  }
  const ph = (await sql`select phone from users where id = ${u.id}`)[0]?.phone;
  if (!ph) return C.noPhone;
  const k = await sql`select c.code, c.expires_at, k.discount_percent,
      exists (select 1 from redemptions r where r.code_id = c.id and not exists (select 1 from redemption_reversals v where v.redemption_id = r.id)) as redeemed
    from codes c join leads l on l.id = c.lead_id join campaigns k on k.id = c.campaign_id where l.phone = ${ph} and c.status = 'active'`;
  return k.length ? k.map((x) => `${C.code} ${x.code}${x.discount_percent !== null ? ` (${x.discount_percent}%)` : ""} – ${x.redeemed ? C.redeemed : `${C.exp} ${day(x.expires_at)}`}`).join("\n") : C.none;
}

// Antwort auf eine normale Nachricht. Gibt null zurueck, wenn nicht geantwortet werden soll.
export async function reply(sql: Sql, a: { channel: Chan; id: string; text: string; lang: ALang }): Promise<string | null> {
  const { channel, id, lang } = a;
  const T = TXT[lang];
  const text = a.text.trim().slice(0, 1000);
  if (!text) return null;
  // Wer alle Nachrichten gestoppt hat, bekommt nichts mehr.
  const stopped = await sql`select e.kind from leads l join lateral (select kind from consent_events where phone = l.phone order by id desc limit 1) e on true
    where (${channel} = 'telegram' and l.telegram_chat_id::text = ${id}) or (${channel} = 'messenger' and l.messenger_psid = ${id}) limit 1`;
  if (stopped.length && stopped[0].kind === "opt_out_all") return null;

  const cmd = parseCmd(text);
  const live = (await sql`select question from chat_pending where channel = ${channel} and chat_id = ${id} and created_at > now() - interval '15 minutes'`)[0];

  if (cmd.t === "yes" || cmd.t === "no") {
    if (!live) return T.nothingPending;
    await sql`delete from chat_pending where channel = ${channel} and chat_id = ${id}`;
    if (cmd.t === "no") return T.cancelled;
    const u = await session(sql, channel, id);
    await sql`insert into handoffs (channel, chat_id, user_id, question) values (${channel}, ${id}, ${u?.id ?? null}, ${live.question})`;
    await audit(sql, "chat", "handoff_created", channel);
    return T.forwarded;
  }
  if (cmd.t === "help") return T.help;
  if (cmd.t === "link_help") return T.linkHelp;
  if (cmd.t === "link") {
    const r = await link(sql, channel, id, cmd.customerNo, cmd.code);
    return r.ok ? T.linked : r.error === "locked" ? T.linkLocked : T.linkFail;
  }
  if (cmd.t === "logout") {
    await sql`delete from chat_links where channel = ${channel} and chat_id = ${id}`;
    return T.loggedOut;
  }
  if (cmd.t === "human") {
    await setPending(sql, channel, id, "(requested a staff member)");
    return T.noMatch;
  }
  if (["project", "permit", "billing", "appointments", "contact", "mycode"].includes(cmd.t) || (cmd.t === "documents")) {
    const u = await session(sql, channel, id);
    if (!u) return T.needLink;
    if (cmd.t === "documents" && u.role !== "client") return documents(sql, u, lang);
    return clientData(sql, u, cmd.t === "mycode" ? "code" : cmd.t, lang);
  }
  if (cmd.t === "status" || cmd.t === "tasks") {
    const u = await session(sql, channel, id);
    if (!u) return T.needLink;
    return cmd.t === "status" ? status(sql, u, lang) : tasks(sql, u, lang);
  }
  // Produkt-/Service-Fragen aus der gepflegten Wissensbasis; nur gepflegte Inhalte, nichts erfunden.
  if (isCustomerNo(text.toUpperCase())) return T.linkHelp;
  const entries = await sql`select id, title, keywords, body from knowledge where active and lang = ${lang} order by updated_at desc`;
  const hit = matchKnowledge(text, entries as never);
  if (hit) return `${hit.title}\n${hit.body}`;
  await setPending(sql, channel, id, text);
  return T.noMatch;
}
