import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { permitReviewEnd } from "@/lib/assistant-core";
import { discountLabel } from "@/lib/codes-core";
import { dateTime, xaf } from "@/lib/format";
import Shell from "@/components/Shell";
import { addAppointment, addDoc, addMilestone, saveBilling, saveClientPhone, saveMediaConsent, savePermit, saveProject, withdrawOwnMedia } from "./actions";
import { tenant } from "@/lib/tenant";

const brand = tenant();

export const dynamic = "force-dynamic";

const L = {
  en: { h: "My project", proj: "Project", status: { planned: "Planned", in_progress: "In progress", on_hold: "On hold", done: "Done" } as Record<string, string>, progress: "Progress %", note: "Note", contact: "Your contact", ms: "Milestones", billing: "Quotes and invoices", appts: "Appointments", docs: "Documents", codes: "My discount code",
    none: "Nothing yet.", due: "due", paid: "paid", of: "of", bst: { open: "Open", accepted: "Accepted", declined: "Declined", paid: "Paid", partial: "Partly paid", overdue: "Overdue" } as Record<string, string>,
    quote: "Quote", invoice: "Invoice", exp: "expires", redeemed: "redeemed", active: "active", pick: "Choose client", save: "Save", add: "Add", name: "Name", cname: "Contact name", cphone: "Contact phone", title: "Title", number: "Number", amount: "Amount (XAF)", paidx: "Paid (XAF)", kind: "Type", place: "Place", url: "Link (https)", starts: "Start", phone: "Client phone (+…, links the discount code)", mc: "Photo and name consents", withdraw: "Withdraw", photo: "Photo publication", nameC: "Name mention", given: "Given", withdrawn: "Withdrawn", until: "until", scope: "Photos / project", channels: "Channels", version: "Consent text version", evidence: "Evidence reference (protected system)", mcHint: "Record only with proof. Entries cannot be edited; a withdrawal is a new entry and applies immediately. Covers only the client's own consent.", staffHint: "Staff view: the client sees exactly this. Test mode: invented data only.", msg: { saved: "Saved.", invalid: "Please check the fields.", client: "Choose a client account." } as Record<string, string> },
  fr: { h: "Mon projet", proj: "Projet", status: { planned: "Prévu", in_progress: "En cours", on_hold: "En pause", done: "Terminé" } as Record<string, string>, progress: "Avancement %", note: "Remarque", contact: "Votre contact", ms: "Étapes", billing: "Devis et factures", appts: "Rendez-vous", docs: "Documents", codes: "Mon code de remise",
    none: "Rien pour l'instant.", due: "échéance", paid: "payé", of: "sur", bst: { open: "Ouvert", accepted: "Accepté", declined: "Refusé", paid: "Payé", partial: "Partiellement payé", overdue: "En retard" } as Record<string, string>,
    quote: "Devis", invoice: "Facture", exp: "expire", redeemed: "utilisé", active: "actif", pick: "Choisir le client", save: "Enregistrer", add: "Ajouter", name: "Nom", cname: "Nom du contact", cphone: "Téléphone du contact", title: "Titre", number: "Numéro", amount: "Montant (XAF)", paidx: "Payé (XAF)", kind: "Type", place: "Lieu", url: "Lien (https)", starts: "Début", phone: "Téléphone du client (+…, relie le code de remise)", mc: "Consentements photo et nom", withdraw: "Retirer", photo: "Publication de photos", nameC: "Mention du nom", given: "Donné", withdrawn: "Retiré", until: "jusqu'au", scope: "Photos / projet", channels: "Canaux", version: "Version du texte", evidence: "Référence de la preuve (système protégé)", mcHint: "À enregistrer uniquement avec preuve. Les entrées ne sont pas modifiables ; un retrait est une nouvelle entrée et s'applique immédiatement. Ne couvre que le consentement du client lui-même.", staffHint: "Vue personnel : le client voit exactement ceci. Mode test : données fictives uniquement.", msg: { saved: "Enregistré.", invalid: "Vérifiez les champs.", client: "Choisissez un compte client." } as Record<string, string> },
} as const;

const PL = {
  en: { h: "Building permit", who: { open: "Not yet defined", el: brand.texts.en.permitResponsible, client: "Client" } as Record<string, string>, by: "Responsible", st: { not_started: "Not started", preparing: "Preparing documents", submitted: "Submitted", notice_posted: "Public notice posted", in_review: "In review", approved: "Approved", refused: "Refused" } as Record<string, string>,
    it: { application: "Application (stamped, signed)", urban_cert: "Certificate of urban planning", ownership: "Proof of ownership (max. 6 months old)", bill_of_works: "Bill of works", site_plan: "Site and location plan", execution_plans: "Execution plans", drainage_plan: "Drainage plan", structural_calc: "Structural calculation (multi-storey)", eia: "Environmental assessment (if required)" } as Record<string, string>,
    state: { missing: "Missing", ready: "Ready", submitted: "Submitted", not_needed: "Not needed" } as Record<string, string>, sub: "Submitted on", rec: "Receipt no.", appr: "Approved on", rev: "Legal review period ends about", hint: "Deadlines and document list come from an unverified text; confirm with the Buea Council. Information only, not legal advice." },
  fr: { h: "Permis de construire", who: { open: "Pas encore défini", el: brand.texts.fr.permitResponsible, client: "Client" } as Record<string, string>, by: "Responsable", st: { not_started: "Pas commencé", preparing: "Préparation du dossier", submitted: "Déposé", notice_posted: "Affichage public fait", in_review: "En instruction", approved: "Accordé", refused: "Refusé" } as Record<string, string>,
    it: { application: "Demande (timbrée, signée)", urban_cert: "Certificat d'urbanisme", ownership: "Preuve de propriété (moins de 6 mois)", bill_of_works: "Devis descriptif", site_plan: "Plan de masse et de situation", execution_plans: "Plans d'exécution", drainage_plan: "Plan d'assainissement", structural_calc: "Note de calcul (étages)", eia: "Étude d'impact (si requise)" } as Record<string, string>,
    state: { missing: "Manquant", ready: "Prêt", submitted: "Déposé", not_needed: "Non requis" } as Record<string, string>, sub: "Déposé le", rec: "N° de récépissé", appr: "Accordé le", rev: "Fin du délai légal d'instruction environ", hint: "Délais et pièces proviennent d'un texte non vérifié ; à confirmer auprès de la Buea Council. Information uniquement, pas un conseil juridique." },
} as const;

export default async function MyPage({ searchParams }: { searchParams: Promise<{ u?: string; m?: string }> }) {
  const user = await requireUser("my");
  const T = L[user.lang];
  const sp = await searchParams;
  const sql = db();
  const edit = levelFor(user.role, "my") >= 2;
  const pick = user.role !== "client";
  const clients = pick ? await sql`select id, name, customer_no from users where role = 'client' and active order by name` : [];
  // Kunden sehen ausschliesslich ihr eigenes Konto, unabhaengig vom Parameter.
  const uid = pick ? (clients.find((c) => c.id === sp.u)?.id as string | undefined) : user.id;
  const msg = sp.m ? T.msg[sp.m] : undefined;

  const hdr = (
    <>
      <h1>{T.h}</h1>
      {msg && <p className="muted" role="status">{msg}</p>}
      {pick && (
        <form method="get" className="card">
          <p className="muted small">{T.staffHint}</p>
          <label>{T.pick}<select name="u" defaultValue={uid ?? ""}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.customer_no})</option>)}</select></label>
          <button>OK</button>
        </form>
      )}
    </>
  );
  if (!uid) return <Shell user={user} active="my">{hdr}<p className="muted">{T.none}</p></Shell>;

  const projects = await sql`select * from client_projects where user_id = ${uid} order by updated_at desc`;
  const ms = projects.length ? await sql`select * from client_milestones where project_id in ${sql(projects.map((p) => p.id))} order by due_date nulls last, title` : [];
  const permit = (await sql`select * from client_permits where user_id = ${uid}`)[0];
  const items = await sql`select item, state from client_permit_items where user_id = ${uid}`;
  const mc = await sql`select distinct on (purpose, scope) purpose, action, scope, channels, valid_until, created_at from media_consents where user_id = ${uid} order by purpose, scope, id desc`;
  const bills = await sql`select * from client_billing where user_id = ${uid} order by created_at desc`;
  const appts = await sql`select * from client_appointments where user_id = ${uid} and starts_at > now() - interval '1 day' order by starts_at`;
  const docs = await sql`select * from client_docs where user_id = ${uid} order by created_at desc`;
  const phone = (await sql`select phone from users where id = ${uid}`)[0]?.phone as string | null;
  const codes = phone ? await sql`select c.code, c.expires_at, k.name, k.discount_percent, k.discount_xaf,
      exists (select 1 from redemptions r where r.code_id = c.id and not exists (select 1 from redemption_reversals v where v.redemption_id = r.id)) as redeemed
    from codes c join leads l on l.id = c.lead_id join campaigns k on k.id = c.campaign_id where l.phone = ${phone} and c.status = 'active'` : [];
  const day = (d: unknown) => (d ? new Date(d as string).toISOString().slice(0, 10) : "");

  return (
    <Shell user={user} active="my">
      {hdr}
      <h2>{T.proj}</h2>
      {projects.length === 0 && <p className="muted">{T.none}</p>}
      {projects.map((p) => (
        <div className="card" key={p.id}>
          <strong>{p.name}</strong> <span className="muted small">{T.status[p.status]}{p.progress_percent !== null ? ` · ${p.progress_percent}%` : ""}</span>
          {p.note && <p>{p.note}</p>}
          {p.contact_name && <p className="small">{T.contact}: {p.contact_name} {p.contact_phone ?? ""}</p>}
          <ul>{ms.filter((m) => m.project_id === p.id).map((m) => <li key={m.id}>{m.done_at ? "✓ " : ""}{m.title}{m.due_date ? ` – ${day(m.due_date)}` : ""}</li>)}</ul>
          {edit && (
            <>
              <form action={addMilestone}><input type="hidden" name="u" value={uid} /><input type="hidden" name="project" value={p.id} />
                <input name="title" placeholder={T.title} required maxLength={120} /> <input name="due" type="date" /> <input name="done" type="date" /> <button>{T.add}</button></form>
              <form action={saveProject}><input type="hidden" name="u" value={uid} /><input type="hidden" name="id" value={p.id} />
                <input name="name" defaultValue={p.name} required maxLength={120} />
                <select name="status" defaultValue={p.status}>{Object.keys(T.status).map((k) => <option key={k} value={k}>{T.status[k]}</option>)}</select>
                <input name="progress" defaultValue={p.progress_percent ?? ""} placeholder="%" size={3} />
                <input name="note" defaultValue={p.note ?? ""} placeholder={T.note} maxLength={1000} />
                <input name="contact_name" defaultValue={p.contact_name ?? ""} placeholder={T.cname} /> <input name="contact_phone" defaultValue={p.contact_phone ?? ""} placeholder={T.cphone} />
                <button>{T.save}</button></form>
            </>
          )}
        </div>
      ))}
      {edit && (
        <form action={saveProject} className="card"><input type="hidden" name="u" value={uid} />
          <input name="name" placeholder={T.name} required maxLength={120} /> <select name="status">{Object.keys(T.status).map((k) => <option key={k} value={k}>{T.status[k]}</option>)}</select> <button>{T.add}</button></form>
      )}

      <h2>{PL[user.lang].h}</h2>
      {!permit && !edit && <p className="muted">{T.none}</p>}
      {(permit || edit) && (() => {
        const P = PL[user.lang];
        const st = (k: string) => items.find((i) => i.item === k)?.state ?? "missing";
        return (
          <div className="card">
            {permit ? (
              <p><strong>{P.st[permit.status]}</strong> · {P.by}: {P.who[permit.responsible]}
                {permit.submitted_on && <> · {P.sub} {day(permit.submitted_on)}{!permit.approved_on && permit.status !== "refused" && <> · {P.rev} {permitReviewEnd(day(permit.submitted_on))}</>}</>}
                {permit.receipt_ref && <> · {P.rec} {permit.receipt_ref}</>}{permit.approved_on && <> · {P.appr} {day(permit.approved_on)}</>}</p>
            ) : <p className="muted">{T.none}</p>}
            {permit?.note && <p>{permit.note}</p>}
            {permit && <ul>{Object.keys(P.it).map((k) => <li key={k}>{P.it[k]}: {P.state[st(k)]}</li>)}</ul>}
            <p className="muted small">{P.hint}</p>
            {edit && (
              <form action={savePermit}><input type="hidden" name="u" value={uid} />
                <select name="responsible" defaultValue={permit?.responsible ?? "open"}>{Object.keys(P.who).map((k) => <option key={k} value={k}>{P.who[k]}</option>)}</select>
                <select name="status" defaultValue={permit?.status ?? "not_started"}>{Object.keys(P.st).map((k) => <option key={k} value={k}>{P.st[k]}</option>)}</select>
                <label>{P.sub} <input name="submitted" type="date" defaultValue={day(permit?.submitted_on)} /></label>
                <label>{P.appr} <input name="approved" type="date" defaultValue={day(permit?.approved_on)} /></label>
                <input name="receipt" placeholder={P.rec} defaultValue={permit?.receipt_ref ?? ""} maxLength={60} />
                <input name="note" placeholder={T.note} defaultValue={permit?.note ?? ""} maxLength={1000} />
                {Object.keys(P.it).map((k) => <label key={k} style={{ display: "block" }}>{P.it[k]} <select name={`item_${k}`} defaultValue={st(k)}>{Object.keys(P.state).map((s2) => <option key={s2} value={s2}>{P.state[s2]}</option>)}</select></label>)}
                <button>{T.save}</button></form>
            )}
          </div>
        );
      })()}

      <h2>{T.billing}</h2>
      {bills.length === 0 ? <p className="muted">{T.none}</p> : bills.map((b) => (
        <div className="card" key={b.id}>
          <strong>{b.kind === "quote" ? T.quote : T.invoice} {b.number}</strong> · {xaf(Number(b.amount_xaf), user.lang)} · {T.bst[b.status]}
          {Number(b.paid_xaf) > 0 && <span className="muted small"> · {T.paid} {xaf(Number(b.paid_xaf), user.lang)} {T.of} {xaf(Number(b.amount_xaf), user.lang)}</span>}
          {b.due_date && <span className="muted small"> · {T.due} {day(b.due_date)}</span>}
        </div>
      ))}
      {edit && (
        <form action={saveBilling} className="card"><input type="hidden" name="u" value={uid} />
          <select name="kind"><option value="quote">{T.quote}</option><option value="invoice">{T.invoice}</option></select>
          <input name="number" placeholder={T.number} required maxLength={40} /> <input name="amount" placeholder={T.amount} required /> <input name="paid" placeholder={T.paidx} defaultValue="0" />
          <select name="status">{Object.keys(T.bst).map((k) => <option key={k} value={k}>{T.bst[k]}</option>)}</select> <input name="due" type="date" /> <button>{T.save}</button></form>
      )}

      <h2>{T.appts}</h2>
      {appts.length === 0 ? <p className="muted">{T.none}</p> : appts.map((a) => <div className="card" key={a.id}>{dateTime(a.starts_at, user.lang)} · {a.title}{a.place ? ` · ${a.place}` : ""}</div>)}
      {edit && (
        <form action={addAppointment} className="card"><input type="hidden" name="u" value={uid} />
          <input name="title" placeholder={T.title} required maxLength={120} /> <input name="starts" type="datetime-local" required /> <input name="place" placeholder={T.place} /> <button>{T.add}</button></form>
      )}

      <h2>{T.docs}</h2>
      {docs.length === 0 ? <p className="muted">{T.none}</p> : docs.map((d) => <div className="card" key={d.id}><a href={d.url} rel="noopener noreferrer" target="_blank">{d.title}</a> <span className="muted small">{d.kind}</span></div>)}
      {edit && (
        <form action={addDoc} className="card"><input type="hidden" name="u" value={uid} />
          <select name="kind">{["contract", "plan", "photo", "other"].map((k) => <option key={k}>{k}</option>)}</select>
          <input name="title" placeholder={T.title} required maxLength={120} /> <input name="url" placeholder={T.url} required /> <button>{T.add}</button></form>
      )}

      <h2>{T.mc}</h2>
      {mc.length === 0 ? <p className="muted">{T.none}</p> : mc.map((m) => (
        <div className="card" key={m.purpose + m.scope}>{m.purpose === "photo" ? T.photo : T.nameC} · {m.scope}{m.channels ? ` · ${m.channels}` : ""}{m.valid_until ? ` · ${T.until} ${day(m.valid_until)}` : ""} · <strong>{m.action === "given" ? T.given : T.withdrawn}</strong>
          {user.role === "client" && m.action === "given" && <form action={withdrawOwnMedia} style={{ display: "inline" }}><input type="hidden" name="purpose" value={m.purpose} /><input type="hidden" name="scope" value={m.scope} /> <button>{T.withdraw}</button></form>}</div>
      ))}
      {edit && (
        <form action={saveMediaConsent} className="card"><input type="hidden" name="u" value={uid} />
          <select name="purpose"><option value="photo">{T.photo}</option><option value="name">{T.nameC}</option></select>
          <select name="action"><option value="given">{T.given}</option><option value="withdrawn">{T.withdrawn}</option></select>
          <input name="scope" placeholder={T.scope} required maxLength={300} /> <input name="channels" placeholder={T.channels} maxLength={200} /> <label>{T.until} <input name="until" type="date" /></label>
          <input name="version" placeholder={T.version} maxLength={40} /> <input name="evidence" placeholder={T.evidence} required maxLength={200} /> <button>{T.save}</button>
          <p className="muted small">{T.mcHint}</p></form>
      )}

      <h2>{T.codes}</h2>
      {codes.length === 0 ? <p className="muted">{T.none}</p> : codes.map((c) => {
        const disc = discountLabel(c.discount_xaf === null ? null : Number(c.discount_xaf), c.discount_percent === null ? null : Number(c.discount_percent));
        return (
        <div className="card" key={c.code}><strong>{c.code}</strong> · {c.name}{disc ? ` · ${disc}` : ""} · {c.redeemed ? T.redeemed : T.active} · {T.exp} {day(c.expires_at)}</div>
        );
      })}
      {edit && (
        <form action={saveClientPhone} className="card"><input type="hidden" name="u" value={uid} />
          <input name="phone" defaultValue={phone ?? ""} placeholder={T.phone} /> <button>{T.save}</button></form>
      )}
    </Shell>
  );
}
