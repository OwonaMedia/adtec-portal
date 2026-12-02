import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { translator } from "@/lib/i18n";
import { ymd } from "@/lib/format";
import { addDiary } from "@/app/actions";
import Shell from "@/components/Shell";
import Attach from "@/components/Attach";
import { attachmentsFor } from "@/lib/files";

export const dynamic = "force-dynamic";

export default async function DiaryPage() {
  const user = await requireUser("diary");
  const t = translator(user.lang);
  const canEdit = levelFor(user.role, "diary") >= 2;
  const rows = await db()`
    select d.id, d.entry_date, d.weather, d.body, u.name as author
    from diary d left join users u on u.id = d.author_id
    order by d.entry_date desc, d.created_at desc limit 200`;

  const files = await attachmentsFor("diary", rows.map((r) => r.id as string));

  return (
    <Shell user={user} active="diary">
      <h1>{t("nav_diary")}</h1>
      {canEdit && (
        <form action={addDiary} className="card">
          <div className="grid2">
            <div><label htmlFor="date">{t("date")}</label><input id="date" name="date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} /></div>
            <div><label htmlFor="weather">{t("weather")}</label><input id="weather" name="weather" maxLength={100} /></div>
          </div>
          <label htmlFor="body">{t("entry")}</label>
          <textarea id="body" name="body" required maxLength={4000} />
          <p><button>{t("add")}</button></p>
        </form>
      )}
      {rows.length === 0 && <p className="muted">{t("noEntries")}</p>}
      {rows.map((r) => (
        <div className="card" key={r.id}>
          <div className="row">
            <strong>{ymd(r.entry_date)}</strong>
            <span className="muted small">{[r.weather, r.author].filter(Boolean).join(" · ")}</span>
          </div>
          <p style={{ whiteSpace: "pre-wrap" }}>{r.body}</p>
          <Attach items={files.get(r.id) ?? []} kind="diary" id={r.id} back="/diary" canAdd={canEdit}
            userId={user.id} isOwner={user.role === "owner"} lang={user.lang} />
        </div>
      ))}
    </Shell>
  );
}
