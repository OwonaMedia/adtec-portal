import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import { ymd } from "@/lib/format";
import { setPermit } from "@/app/actions";
import Shell from "@/components/Shell";
import Attach from "@/components/Attach";
import { attachmentsFor } from "@/lib/files";

export const dynamic = "force-dynamic";
const STATUSES = ["todo", "submitted", "approved", "rejected"];

export default async function PermitsPage() {
  const user = await requireUser("permits");
  const t = translator(user.lang);
  const canEdit = levelFor(user.role, "permits") >= 2;
  const rows = await db()`select id, name, authority, status, note, due_date from permits order by pos`;

  const files = await attachmentsFor("permit", rows.map((r) => r.id as string));

  return (
    <Shell user={user} active="permits">
      <h1>{t("nav_permits")}</h1>
      {rows.length === 0 && <p className="muted">{t("noEntries")}</p>}
      {rows.map((r) => (
        <div className="card" key={r.id}>
          <div className="row">
            <strong>{r.name}</strong>
            <span className="badge">{t(`pm_${r.status}` as Key)}</span>
          </div>
          {r.authority && <div className="muted small">{t("authority")}: {r.authority}</div>}
          {canEdit ? (
            <form action={setPermit.bind(null, r.id)}>
              <div className="grid2">
                <div>
                  <label htmlFor={`s-${r.id}`}>{t("status")}</label>
                  <select id={`s-${r.id}`} name="status" defaultValue={r.status}>
                    {STATUSES.map((s) => <option key={s} value={s}>{t(`pm_${s}` as Key)}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor={`d-${r.id}`}>{t("due")}</label>
                  <input id={`d-${r.id}`} name="due" type="date" defaultValue={ymd(r.due_date)} />
                </div>
              </div>
              <label htmlFor={`n-${r.id}`}>{t("note")}</label>
              <input id={`n-${r.id}`} name="note" defaultValue={r.note ?? ""} maxLength={1000} />
              <p><button>{t("save")}</button></p>
            </form>
          ) : (
            <p className="muted small">{r.due_date ? `${t("due")}: ${ymd(r.due_date)}` : ""} {r.note ?? ""}</p>
          )}
          <Attach items={files.get(r.id) ?? []} kind="permit" id={r.id} back="/permits" canAdd={canEdit}
            userId={user.id} isOwner={user.role === "owner"} lang={user.lang} />
        </div>
      ))}
    </Shell>
  );
}
