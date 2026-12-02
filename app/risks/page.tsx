import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { levelFor, ROLE_KEYS } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import { addRisk, setRisk } from "@/app/actions";
import Shell from "@/components/Shell";
import Attach from "@/components/Attach";
import { attachmentsFor } from "@/lib/files";

export const dynamic = "force-dynamic";
const STATUSES = ["open", "mitigated", "closed"];
const SEVERITIES = ["high", "medium", "low"];

export default async function RisksPage() {
  const user = await requireUser("risks");
  const t = translator(user.lang);
  const canEdit = levelFor(user.role, "risks") >= 2;
  const all = user.role === "owner" || user.role === "site_manager";

  const rows = await db()`
    select id, title, description, severity, status, owner_role from risks
    order by (status = 'closed'), case severity when 'high' then 0 when 'medium' then 1 else 2 end, created_at`;

  const files = await attachmentsFor("risk", rows.map((r) => r.id as string));

  return (
    <Shell user={user} active="risks">
      <h1>{t("nav_risks")}</h1>

      {canEdit && (
        <form action={addRisk} className="card">
          <label htmlFor="title">{t("title")}</label>
          <input id="title" name="title" required maxLength={300} />
          <div className="grid2">
            <div>
              <label htmlFor="severity">{t("sv_high")} / {t("sv_medium")} / {t("sv_low")}</label>
              <select id="severity" name="severity" defaultValue="medium">
                {SEVERITIES.map((s) => <option key={s} value={s}>{t(`sv_${s}` as Key)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="owner">{t("assignee")}</label>
              {all ? (
                <select id="owner" name="owner">
                  <option value="">{t("anyone")}</option>
                  {ROLE_KEYS.map((r) => <option key={r} value={r}>{t(`role_${r}` as Key)}</option>)}
                </select>
              ) : (
                <input value={t(`role_${user.role}` as Key)} disabled readOnly />
              )}
            </div>
          </div>
          <label htmlFor="description">{t("description")}</label>
          <textarea id="description" name="description" maxLength={2000} />
          <p><button>{t("add")}</button></p>
        </form>
      )}

      {rows.length === 0 && <p className="muted">{t("noEntries")}</p>}
      {rows.map((r) => {
        const mine = all || r.owner_role === user.role;
        return (
          <div className="card" key={r.id}>
            <div className="row">
              <strong>{r.title}</strong>
              <span>
                <span className={`badge sev-${r.severity}`}>{t(`sv_${r.severity}` as Key)}</span>{" "}
                <span className="badge">{t(`rs_${r.status}` as Key)}</span>
              </span>
            </div>
            {r.owner_role && <div className="muted small">{t(`role_${r.owner_role}` as Key)}</div>}
            {r.description && <p>{r.description}</p>}
            {canEdit && mine && (
              <form action={setRisk.bind(null, r.id)} className="inline">
                <div>
                  <label htmlFor={`s-${r.id}`}>{t("status")}</label>
                  <select id={`s-${r.id}`} name="status" defaultValue={r.status}>
                    {STATUSES.map((s) => <option key={s} value={s}>{t(`rs_${s}` as Key)}</option>)}
                  </select>
                </div>
                <button>{t("save")}</button>
              </form>
            )}
            <Attach items={files.get(r.id) ?? []} kind="risk" id={r.id} back="/risks" canAdd={canEdit && mine}
              userId={user.id} isOwner={user.role === "owner"} lang={user.lang} />
          </div>
        );
      })}
    </Shell>
  );
}
