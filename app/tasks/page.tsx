import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { ROLE_KEYS } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import { taskText } from "@/lib/task-text";
import { canCreate, isManager, canWorkTask } from "@/lib/task-rights";
import { ymd } from "@/lib/format";
import { createTask, toggleDone } from "@/app/task-actions";
import Shell from "@/components/Shell";
import Tip from "@/components/Tip";

export const dynamic = "force-dynamic";
const AREAS = ["plot", "terrain", "design", "utilities", "site", "legal"];
const VIEWS = ["open", "mine", "overdue", "done", "all"] as const;

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ v?: string; a?: string }> }) {
  const user = await requireUser("tasks");
  const sp = await searchParams;
  const t = translator(user.lang);
  const x = taskText(user.lang);
  const manager = canCreate(user);
  const full = isManager(user);
  const view = (VIEWS as readonly string[]).includes(sp.v ?? "") ? (sp.v as (typeof VIEWS)[number]) : "open";
  const area = AREAS.includes(sp.a ?? "") ? (sp.a as string) : "";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Douala" });

  const rows = await db()`
    select t.id, t.area, t.title, t.status, t.priority, t.assignee_role, t.assignee_user, t.due_date,
           u.name as assignee_name, t.created_by, cu.name as creator_name,
           (select count(*) from task_items i where i.task_id = t.id)::int as n_items,
           (select count(*) from task_items i where i.task_id = t.id and i.done)::int as n_done
    from tasks t left join users u on u.id = t.assignee_user left join users cu on cu.id = t.created_by
    where (${user.role !== "contractor"} or t.assignee_role = ${user.role} or t.assignee_user = ${user.id})
      and (${area} = '' or t.area = ${area})
    order by (t.status = 'done'), case t.priority when 'high' then 0 when 'normal' then 1 else 2 end,
             t.due_date nulls last, t.created_at`;

  const isLate = (r: (typeof rows)[number]) => r.status !== "done" && r.due_date && ymd(r.due_date) < today;
  const isMineRow = (r: (typeof rows)[number]) =>
    r.assignee_user ? r.assignee_user === user.id : r.assignee_role === user.role;
  const nOpen = rows.filter((r) => r.status !== "done").length;
  const nLate = rows.filter(isLate).length;
  const nDone = rows.length - nOpen;
  const shown = rows.filter((r) =>
    view === "all" ? true :
    view === "done" ? r.status === "done" :
    view === "overdue" ? isLate(r) :
    view === "mine" ? r.status !== "done" && isMineRow(r) :
    r.status !== "done");

  const people = manager
    ? await db()`select id, name, role from users where active order by name`
    : [];
  const href = (v: string, a: string) => `/tasks?v=${v}${a ? `&a=${a}` : ""}`;

  return (
    <Shell user={user} active="tasks">
      <h1>{t("nav_tasks")}</h1>
      <p className="muted small">
        {nOpen} {x.summaryOpen} · <span style={nLate ? { color: "#b3261e", fontWeight: 600 } : undefined}>{nLate} {x.summaryOverdue}</span> · {nDone} {x.summaryDone}
      </p>

      {manager ? (
        <details className="card">
          <summary><strong>+ {x.newTask}</strong></summary>
          <form action={createTask}>
            <p className="muted small">{x.newTask}<Tip k="task_new" lang={user.lang} />{!full && <><br />{x.requestNote}</>}</p>
            <label htmlFor="title">{t("title")}</label>
            <input id="title" name="title" required maxLength={300} />
            <div className="grid2">
              <div>
                <label htmlFor="area">{t("area")}</label>
                <select id="area" name="area" defaultValue="site">
                  {AREAS.map((a) => <option key={a} value={a}>{t(`area_${a}` as Key)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="priority">{x.priority}</label>
                <select id="priority" name="priority" defaultValue="normal">
                  <option value="low">{x.pr_low}</option>
                  <option value="normal">{x.pr_normal}</option>
                  <option value="high">{x.pr_high}</option>
                </select>
              </div>
              <div>
                <label htmlFor="assignee">{x.assignTo}</label>
                <select id="assignee" name="assignee" defaultValue="" required={!full}>
                  <option value="">{x.unassigned}</option>
                  <optgroup label={x.roleGroup}>
                    {ROLE_KEYS.map((r) => <option key={r} value={`r:${r}`}>{t(`role_${r}` as Key)}</option>)}
                  </optgroup>
                  <optgroup label={x.personGroup}>
                    {people.map((p) => <option key={p.id as string} value={`u:${p.id}`}>{p.name as string} ({t(`role_${p.role}` as Key)})</option>)}
                  </optgroup>
                </select>
              </div>
              <div>
                <label htmlFor="due">{t("due")}</label>
                <input id="due" name="due" type="date" />
              </div>
            </div>
            <label htmlFor="description">{t("description")}</label>
            <textarea id="description" name="description" maxLength={2000} />
            <label htmlFor="items">{x.checklistHint}</label>
            <textarea id="items" name="items" rows={4} />
            <p><button>{x.create}</button></p>
          </form>
        </details>
      ) : (
        <p className="muted small">{x.onlyManagers}</p>
      )}

      <p className="small">
        <Tip k="task_filters" lang={user.lang} />{" "}
        {VIEWS.map((v) => (
          <Link key={v} href={href(v, area)} style={{ marginRight: 12, fontWeight: v === view ? 700 : 400 }}>
            {x[`v_${v}` as "v_open"]}
          </Link>
        ))}
      </p>
      <p className="small">
        <Link href={href(view, "")} style={{ marginRight: 10, fontWeight: area === "" ? 700 : 400 }}>{x.allAreas}</Link>
        {AREAS.map((a) => (
          <Link key={a} href={href(view, a)} style={{ marginRight: 10, fontWeight: a === area ? 700 : 400 }}>
            {t(`area_${a}` as Key)}
          </Link>
        ))}
      </p>

      {shown.length === 0 && <p className="muted">{t("noEntries")}</p>}
      {shown.map((r) => {
        const id = r.id as string;
        const late = isLate(r);
        const work = canWorkTask(user, { assignee_role: r.assignee_role as string | null, assignee_user: r.assignee_user as string | null, created_by: r.created_by as string | null });
        return (
          <div className="card" key={id} style={late ? { borderColor: "#b3261e" } : undefined}>
            <div className="row">
              <span>
                <Link href={`/tasks/${id}`}><strong>{r.title as string}</strong></Link>
              </span>
              <span>
                {r.priority === "high" && <span className="badge" style={{ marginRight: 6 }}>{x.pr_high}</span>}
                <span className="badge">{t(`st_${r.status}` as Key)}</span>
              </span>
            </div>
            <div className="muted small">
              {t(`area_${r.area}` as Key)}
              {r.assignee_name ? ` · ${r.assignee_name}` : r.assignee_role ? ` · ${t(`role_${r.assignee_role}` as Key)}` : ` · ${x.unassigned}`}
              {r.due_date ? <> · {t("due")}: <span style={late ? { color: "#b3261e", fontWeight: 600 } : undefined}>{ymd(r.due_date)}{late ? ` (${x.overdue})` : ""}</span></> : ""}
              {r.creator_name && r.created_by !== user.id && (r.assignee_user === user.id || (!r.assignee_user && r.assignee_role === user.role)) ? ` · ${x.requestedBy} ${r.creator_name}` : ""}
              {(r.n_items as number) > 0 ? ` · ${x.progress} ${r.n_done}/${r.n_items}` : ""}
            </div>
            {work && (
              <form action={toggleDone.bind(null, id, "/tasks")}>
                <button>{r.status === "done" ? x.reopen : x.markDone}</button>
              </form>
            )}
          </div>
        );
      })}
    </Shell>
  );
}
