import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { dateTime, xaf } from "@/lib/format";
import { discountLabel, maskPhone } from "@/lib/codes-core";
import Shell from "@/components/Shell";
import { manualStop, redeemLocal, reverse, saveCampaign } from "./actions";

export const dynamic = "force-dynamic";

const L = {
  en: { h: "Codes and redemptions", camps: "Campaigns", name: "Name", slug: "Link slug", prefix: "Prefix", comm: "Commission % (of profit)", disc: "Discount %", discXaf: "Discount (XAF, fixed)", days: "Valid days",
    unset: "not set", active: "Active", save: "Save", newc: "New campaign", redeem: "Record local redemption", code: "Code", order: "Order / invoice no.", value: "Order value (XAF)", profit: "Profit (XAF)",
    record: "Record", codes: "Codes", status: "Status", expires: "Expires", redeemed: "redeemed", open: "open", reversed: "reversed", reds: "Redemptions",
    channel: "Channel", reason: "Reason for reversal", rev: "Reverse", report: "Monthly report (CSV)", month: "Month", dl: "Download", outbox: "Message queue (test mode: nothing is sent)",
    stop: "Record opt-out (STOP) received by email or other", phone: "Phone (+…)", all: "STOP ALL (all messages)", promo: "STOP (promotions)", total: "Commission total (not reversed)",
    link: "Campaign link", kind: "Type", when: "Time", ok: "Done.", err: "Not saved: ", none: "No entries." },
  fr: { h: "Codes et utilisations", camps: "Campagnes", name: "Nom", slug: "Slug du lien", prefix: "Préfixe", comm: "Commission % (du bénéfice)", disc: "Remise %", discXaf: "Remise (XAF, fixe)", days: "Jours de validité",
    unset: "non défini", active: "Active", save: "Enregistrer", newc: "Nouvelle campagne", redeem: "Enregistrer une utilisation en magasin", code: "Code", order: "N° commande / facture", value: "Montant (XAF)", profit: "Bénéfice (XAF)",
    record: "Enregistrer", codes: "Codes", status: "Statut", expires: "Expire", redeemed: "utilisé", open: "ouvert", reversed: "annulé", reds: "Utilisations",
    channel: "Canal", reason: "Motif de l'annulation", rev: "Annuler", report: "Rapport mensuel (CSV)", month: "Mois", dl: "Télécharger", outbox: "File des messages (mode test : rien n'est envoyé)",
    stop: "Enregistrer un STOP reçu par e-mail ou autre", phone: "Téléphone (+…)", all: "STOP TOUT (tous les messages)", promo: "STOP (promotions)", total: "Total commission (hors annulations)",
    link: "Lien de campagne", kind: "Type", when: "Heure", ok: "Fait.", err: "Non enregistré : ", none: "Aucune entrée." },
} as const;

export default async function CodesPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const user = await requireUser("codes");
  const T = L[user.lang];
  const edit = levelFor(user.role, "codes") >= 2;
  const owner = user.role === "owner";
  const m = (await searchParams).m ?? "";
  const sql = db();

  const camps = await sql`select * from campaigns order by created_at desc`;
  const codes = await sql`select c.code, c.status, c.expires_at, k.name as campaign, l.phone,
      exists (select 1 from redemptions r where r.code_id = c.id and not exists (select 1 from redemption_reversals v where v.redemption_id = r.id)) as redeemed
    from codes c join campaigns k on k.id = c.campaign_id join leads l on l.id = c.lead_id order by c.created_at desc limit 100`;
  const reds = await sql`select r.id, r.created_at, r.channel, r.order_ref, r.order_value_xaf, r.profit_xaf, r.commission_xaf, c.code, v.reason, v.created_at as reversed_at
    from redemptions r join codes c on c.id = r.code_id left join redemption_reversals v on v.redemption_id = r.id order by r.created_at desc limit 100`;
  const total = reds.filter((r) => !r.reversed_at).reduce((a, r) => a + Number(r.commission_xaf ?? 0), 0);
  const outbox = edit ? await sql`select kind, phone, status, created_at, body from outbox order by created_at desc limit 20` : [];
  const showBody = owner && process.env.TEST_SHOW_OUTBOX === "1";
  const nowMonth = new Date().toISOString().slice(0, 7);

  return (
    <Shell user={user} active="codes">
      <h1>{T.h}</h1>
      {m && <p className={m.startsWith("saved") || m === "redeemed" || m === "reversed" || m === "stopped" ? "muted" : "error"} role="status">
        {["saved", "redeemed", "reversed", "stopped"].includes(m) ? T.ok : `${T.err}${m}`}</p>}

      <div className="card"><div className="muted small">{T.total}</div><strong>{xaf(total, user.lang)}</strong></div>

      <h2>{T.camps}</h2>
      {camps.length === 0 ? <p className="muted">{T.none}</p> : camps.map((c) => (
        <div className="card" key={c.id}>
          <strong>{c.name}</strong> <span className="muted small">{c.prefix} · {T.link}: /c/{c.slug}</span>
          {owner ? (
            <form action={saveCampaign}>
              <input type="hidden" name="id" value={c.id} />
              <div className="grid2">
                <div><label>{T.comm}</label><input name="commission" defaultValue={c.commission_percent ?? ""} placeholder={T.unset} /></div>
                <div><label>{T.discXaf}</label><input name="discount_xaf" defaultValue={c.discount_xaf ?? ""} placeholder={T.unset} inputMode="numeric" /></div>
                <div><label>{T.disc}</label><input name="discount" defaultValue={c.discount_percent ?? ""} placeholder={T.unset} /></div>
              </div>
              <label>{T.days}</label><input name="days" defaultValue={c.valid_days} />
              <p><label><input type="checkbox" name="active" defaultChecked={c.active} /> {T.active}</label> <button>{T.save}</button></p>
            </form>
          ) : (
            <p className="small">{T.comm}: {c.commission_percent ?? T.unset} · {T.disc}: {discountLabel(c.discount_xaf === null ? null : Number(c.discount_xaf), c.discount_percent === null ? null : Number(c.discount_percent)) ?? T.unset} · {T.days}: {c.valid_days}</p>
          )}
        </div>
      ))}
      {owner && (
        <form action={saveCampaign} className="card">
          <h3>{T.newc}</h3>
          <div className="grid2">
            <div><label>{T.name}</label><input name="name" required maxLength={100} /></div>
            <div><label>{T.slug}</label><input name="slug" required pattern="[a-z0-9\-]{2,40}" /></div>
            <div><label>{T.prefix}</label><input name="prefix" required pattern="[A-Za-z0-9]{2,8}" /></div>
            <div><label>{T.days}</label><input name="days" defaultValue="30" /></div>
            <div><label>{T.comm}</label><input name="commission" defaultValue="30" placeholder={T.unset} /></div>
            <div><label>{T.discXaf}</label><input name="discount_xaf" defaultValue="5000" placeholder={T.unset} inputMode="numeric" /></div>
            <div><label>{T.disc}</label><input name="discount" placeholder={T.unset} /></div>
          </div>
          <p><button>{T.save}</button></p>
        </form>
      )}

      {edit && (
        <form action={redeemLocal} className="card">
          <h2>{T.redeem}</h2>
          <div className="grid2">
            <div><label>{T.code}</label><input name="code" required maxLength={40} /></div>
            <div><label>{T.order}</label><input name="order_ref" required maxLength={100} /></div>
          </div>
          <div className="grid2">
            <div><label>{T.value}</label><input name="value" inputMode="numeric" required /></div>
            <div><label>{T.profit}</label><input name="profit" inputMode="numeric" placeholder={T.unset} /></div>
          </div>
          <p><button>{T.record}</button></p>
        </form>
      )}

      <h2>{T.reds}</h2>
      {reds.length === 0 ? <p className="muted">{T.none}</p> : (
        <div className="scroll"><table>
          <thead><tr><th>{T.when}</th><th>{T.code}</th><th>{T.channel}</th><th>{T.order}</th><th>{T.value}</th><th>{T.profit}</th><th>{T.comm}</th><th>{T.status}</th></tr></thead>
          <tbody>{reds.map((r) => (
            <tr key={r.id}>
              <td>{dateTime(r.created_at, user.lang)}</td><td>{r.code}</td><td>{r.channel}</td><td>{r.order_ref}</td>
              <td>{xaf(r.order_value_xaf, user.lang)}</td><td>{r.profit_xaf === null ? T.unset : xaf(r.profit_xaf, user.lang)}</td><td>{r.commission_xaf === null ? T.unset : xaf(r.commission_xaf, user.lang)}</td>
              <td>{r.reversed_at ? `${T.reversed}: ${r.reason}` : edit ? (
                <form action={reverse}><input type="hidden" name="id" value={r.id} />
                  <input name="reason" placeholder={T.reason} required minLength={3} maxLength={300} /> <button className="secondary">{T.rev}</button></form>
              ) : T.redeemed}</td>
            </tr>))}</tbody>
        </table></div>
      )}

      <h2>{T.codes}</h2>
      {codes.length === 0 ? <p className="muted">{T.none}</p> : (
        <div className="scroll"><table>
          <thead><tr><th>{T.code}</th><th>{T.camps}</th><th>{T.status}</th><th>{T.expires}</th>{edit && <th>{T.phone}</th>}</tr></thead>
          <tbody>{codes.map((c) => (
            <tr key={c.code}><td>{c.code}</td><td>{c.campaign}</td><td>{c.status !== "active" ? c.status : c.redeemed ? T.redeemed : T.open}</td>
              <td>{dateTime(c.expires_at, user.lang)}</td>{edit && <td>{maskPhone(c.phone)}</td>}</tr>))}</tbody>
        </table></div>
      )}

      <form action="/codes/report" method="get" className="card">
        <h2>{T.report}</h2>
        <label htmlFor="month">{T.month}</label><input id="month" name="month" defaultValue={nowMonth} pattern="\d{4}-(0[1-9]|1[0-2])" />
        <p><button>{T.dl}</button></p>
      </form>

      {edit && (
        <>
          <form action={manualStop} className="card">
            <h2>{T.stop}</h2>
            <label>{T.phone}</label><input name="phone" required />
            <p><label><input type="radio" name="scope" value="promo" defaultChecked /> {T.promo}</label>{" "}
              <label><input type="radio" name="scope" value="all" /> {T.all}</label></p>
            <input type="hidden" name="channel" value="email" />
            <p><button>{T.record}</button></p>
          </form>
          <h2>{T.outbox}</h2>
          <div className="scroll"><table>
            <thead><tr><th>{T.when}</th><th>{T.kind}</th><th>{T.phone}</th><th>{T.status}</th>{showBody && <th>Text</th>}</tr></thead>
            <tbody>{outbox.map((o, i) => (
              <tr key={i}><td>{dateTime(o.created_at, user.lang)}</td><td>{o.kind}</td><td>{maskPhone(o.phone)}</td><td>{o.status}</td>{showBody && <td>{o.body}</td>}</tr>))}</tbody>
          </table></div>
        </>
      )}
    </Shell>
  );
}
