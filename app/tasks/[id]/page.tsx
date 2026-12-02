import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { ROLE_KEYS } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import { taskText } from "@/lib/task-text";
import { canEditTask, canSeeTask, canWorkTask } from "@/lib/task-rights";
import { dateTime, ymd } from "@/lib/format";
import {
  addItem, addTaskComment, deleteTask, removeItem, setTaskStatus, toggleDone, toggleItem, updateTask,
} from "@/app/task-actions";
import Shell from "@/components/Shell";
import Tip from "@/components/Tip";
import ConfirmButton from "@/components/ConfirmButton";
import Attach, { FileList } from "@/components/Attach";
import { ACCEPT, attachmentsFor } from "@/lib/files";

export const dynamic = "force-dynamic";
const AREAS = ["plot", "terrain", "design", "utilities", "site", "legal"];
const STATUSES = ["open", "doing", "done", "blocked"];

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("tasks");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const t = translator(user.lang);
  const x = taskText(user.lang);

  const rows = await db()`
    select t.*, a.name as assignee_name, c.name as creator_name, d.name as done_name
    from tasks t left join users a on a.id = t.assignee_user
      left join users c on c.id = t.created_by left join users d on d.id = t.completed_by
    where t.id = ${id}`;
  if (!rows.length) notFound();
  const r = rows[0];
  const scope = { assignee_role: r.assignee_role as string | null, assignee_user: r.assignee_user as string | null, created_by: r.created_by as string | null };
  if (!canSeeTask(user, scope)) notFound();
  const manager = canEditTask(user, scope);
  const work = canWorkTask(user, scope);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Douala" });
  const late = r.status !== "done" && r.due_date && ymd(r.due_date) < today;

  const items = await db()`select i.id, i.text, i.done, i.done_at, u.name as done_name
    from task_items i left join users u on u.id = i.done_by where i.task_id = ${id} order by i.pos`;
  const comments = await db()`select c.id, c.body, c.created_at, u.name from comments c
    left join users u on u.id = c.author_id where c.kind = 'task' and c.ref_id = ${id} order by c.created_at`;
  const events = await db()`select e.kind, e.arg, e.created_at, u.name from task_events e
    left join users u on u.id = e.user_id where e.task_id = ${id} order by e.created_at desc limit 50`;
  const people = manager ? await db()`select id, name, role from users where active order by name` : [];
  const taskFiles = await attachmentsFor("task", [id]);
  const commentFiles = await attachmentsFor("comment", comments.map((c) => c.id as string));

  const label = (v: string | null): string => {
    if (!v) return "";
    if (v.startsWith("role:")) return t(`role_${v.slice(5)}` as Key);
    if (v.startsWith("user:")) return v.slice(5);
    if (["open", "doing", "done", "blocked"].includes(v)) return t(`st_${v}` as Key);
    if (["low", "normal", "high"].includes(v)) return x[`pr_${v}` as "pr_low"];
    return v;
  };
  const current = r.assignee_user ? `u:${r.assignee_user}` : r.assignee_role ? `r:${r.assignee_role}` : "";
  const nDone = items.filter((i) => i.done).length;
  const back = `/tasks/${id}`;

  return (
    <Shell user={user} active="tasks">
      <p className="small"><Link href="/tasks">← {x.back}</Link></p>
      <h1>{r.title as string}</h1>
      <div className="card" style={late ? { borderColor: "#b3261e" } : undefined}>
        <div className="row">
          <span className="badge">{t(`st_${r.status}` as Key)}</span>
          <span className="muted small">{x.priority}: {x[`pr_${r.priority}` as "pr_low"]}</span>
        </div>
        <p className="muted small">
          {t(`area_${r.area}` as Key)}
          {r.assignee_name ? ` · ${r.assignee_name}` : r.assignee_role ? ` · ${t(`role_${r.assignee_role}` as Key)}` : ` · ${x.unassigned}`}
          {r.due_date ? <> · {t("due")}: <span style={late ? { color: "#b3261e", fontWeight: 600 } : undefined}>{ymd(r.due_date)}{late ? ` (${x.overdue})` : ""}</span></> : ""}
          {r.creator_name ? ` · ${x.createdBy} ${r.creator_name}` : ""}
          {r.status === "done" && r.done_name ? ` · ${x.doneBy} ${r.done_name}` : ""}
        </p>
        {r.description && <p style={{ whiteSpace: "pre-wrap" }}>{r.description as string}</p>}
        {work ? (
          <div className="inline">
            <Tip k="task_status" lang={user.lang} />
            <form action={toggleDone.bind(null, id, back)}>
              <button>{r.status === "done" ? x.reopen : x.markDone}</button>
            </form>
            <form action={setTaskStatus.bind(null, id, back)} className="inline">
              <div>
                <label htmlFor="status">{t("status")}</label>
                <select id="status" name="status" defaultValue={r.status as string}>
                  {STATUSES.map((s) => <option key={s} value={s}>{t(`st_${s}` as Key)}</option>)}
                </select>
              </div>
              <button>{t("save")}</button>
            </form>
          </div>
        ) : (
          <p className="muted small">{x.noAccess}</p>
        )}
      </div>

      <h2>{x.checklist}{items.length > 0 ? ` (${nDone}/${items.length})` : ""}<Tip k="task_checklist" lang={user.lang} /></h2>
      <div className="card">
        {items.length === 0 && <p className="muted small">{t("noEntries")}</p>}
        {items.map((i) => (
          <div className="row" key={i.id as string}>
            <form action={toggleItem.bind(null, i.id as string)}>
              <button disabled={!work} aria-label={i.text as string}>{i.done ? "☑" : "☐"}</button>{" "}
              <span style={i.done ? { textDecoration: "line-through" } : undefined}>{i.text as string}</span>
              {i.done && i.done_name ? <span className="muted small"> · {i.done_name as string}</span> : null}
            </form>
            {work && (
              <form action={removeItem.bind(null, i.id as string)}>
                <button className="danger">{x.removeItem}</button>
              </form>
            )}
          </div>
        ))}
        {work && (
          <form action={addItem.bind(null, id)} className="inline">
            <div>
              <label htmlFor="text">{x.addItem}</label>
              <input id="text" name="text" required maxLength={200} placeholder={x.itemPh} />
            </div>
            <button>{t("add")}</button>
          </form>
        )}
      </div>

      <Attach items={taskFiles.get(id) ?? []} kind="task" id={id} back={back} canAdd={work}
        userId={user.id} isOwner={user.role === "owner"} lang={user.lang} />

      <h2>{x.comments}<Tip k="task_comments" lang={user.lang} /></h2>
      {comments.length === 0 && <p className="muted small">{x.noComments}</p>}
      {comments.map((c) => (
        <div className="card" key={c.id as string}>
          <div className="muted small">{(c.name as string) ?? "—"} · {dateTime(c.created_at, user.lang)}</div>
          <p style={{ whiteSpace: "pre-wrap" }}>{c.body as string}</p>
          <FileList items={commentFiles.get(c.id as string) ?? []} />
        </div>
      ))}
      <form action={addTaskComment.bind(null, id)} className="card">
        <textarea name="body" required maxLength={2000} placeholder={x.writeComment} aria-label={x.comments} />
        <input type="file" name="files" multiple accept={ACCEPT} />
        <p><button>{x.send}</button></p>
      </form>

      {manager && (
        <details className="card">
          <summary><strong>{x.edit}</strong></summary>
          <form action={updateTask.bind(null, id)}>
            <p className="muted small">{x.edit}<Tip k="task_edit" lang={user.lang} /></p>
            <label htmlFor="etitle">{t("title")}</label>
            <input id="etitle" name="title" required maxLength={300} defaultValue={r.title as string} />
            <div className="grid2">
              <div>
                <label htmlFor="earea">{t("area")}</label>
                <select id="earea" name="area" defaultValue={r.area as string}>
                  {AREAS.map((a) => <option key={a} value={a}>{t(`area_${a}` as Key)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="eprio">{x.priority}</label>
                <select id="eprio" name="priority" defaultValue={r.priority as string}>
                  <option value="low">{x.pr_low}</option>
                  <option value="normal">{x.pr_normal}</option>
                  <option value="high">{x.pr_high}</option>
                </select>
              </div>
              <div>
                <label htmlFor="eassignee">{x.assignTo}</label>
                <select id="eassignee" name="assignee" defaultValue={current}>
                  <option value="">{x.unassigned}</option>
                  <optgroup label={x.roleGroup}>
                    {ROLE_KEYS.map((k) => <option key={k} value={`r:${k}`}>{t(`role_${k}` as Key)}</option>)}
                  </optgroup>
                  <optgroup label={x.personGroup}>
                    {people.map((p) => <option key={p.id as string} value={`u:${p.id}`}>{p.name as string} ({t(`role_${p.role}` as Key)})</option>)}
                  </optgroup>
                </select>
              </div>
              <div>
                <label htmlFor="edue">{t("due")}</label>
                <input id="edue" name="due" type="date" defaultValue={ymd(r.due_date)} />
              </div>
            </div>
            <label htmlFor="edesc">{t("description")}</label>
            <textarea id="edesc" name="description" maxLength={2000} defaultValue={(r.description as string) ?? ""} />
            <p><button>{t("save")}</button></p>
          </form>
          {manager && (
            <form action={deleteTask.bind(null, id)}>
              <ConfirmButton className="danger" message={t("confirmRemove")}>{t("remove")}</ConfirmButton>
            </form>
          )}
        </details>
      )}

      <h2>{x.history}<Tip k="task_history" lang={user.lang} /></h2>
      <ul className="plain small">
        {events.map((e, k) => (
          <li key={k}>
            <span className="muted">{dateTime(e.created_at, user.lang)}</span> · {(e.name as string) ?? "—"} {x[`ev_${e.kind}` as "ev_created"]}
            {e.arg ? ` ${label(e.arg as string)}` : ""}
          </li>
        ))}
      </ul>
    </Shell>
  );
}
