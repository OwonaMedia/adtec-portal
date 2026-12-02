import Link from "next/link";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { ROLE_KEYS, isRole, levelFor } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import { msgText } from "@/lib/msg-text";
import { dateTime } from "@/lib/format";
import { postComment, postMessage } from "@/app/msg-actions";
import Shell from "@/components/Shell";
import { FileList } from "@/components/Attach";
import { ACCEPT, attachmentsFor, readFlash, type Att } from "@/lib/files";
import { errText, fileText } from "@/lib/file-text";
import { markRead } from "@/lib/unread";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/;

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Sp = { v?: string; c?: string; u?: string; k?: string; id?: string };

function Entry({ who, at, text, lang, files }: { who: string; at: unknown; text: string; lang: "en" | "fr"; files?: Att[] }) {
  return (
    <div className="card">
      <div className="muted small">{who} · {dateTime(at as string, lang)}</div>
      <p style={{ whiteSpace: "pre-wrap", margin: "4px 0 0" }}>{text}</p>
      {files && <FileList items={files} />}
    </div>
  );
}

export default async function MessagesPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "client") redirect("/my");
  const sp = await searchParams;
  const t = translator(user.lang);
  const m = msgText(user.lang);
  const v = sp.v === "dm" || sp.v === "th" ? sp.v : "ch";
  const fx = fileText(user.lang);
  const flash = await readFlash("msg", "-");
  const flashText = flash ? errText(user.lang, flash) : null;
  const fileField = (
    <>
      <label htmlFor="msgfiles">{fx.add}</label>
      <input id="msgfiles" name="files" type="file" multiple accept={ACCEPT} />
      <p className="muted small">{fx.hint}</p>
      {flashText && <p className="error" role="alert">{flashText}</p>}
    </>
  );
  const chName = (c: string) => (c === "all" ? m.ch_all : t(`role_${c.slice(5)}` as Key));

  const tabs = (
    <nav aria-label="Messages">
      {([["ch", m.channels], ["dm", m.direct], ["th", m.threads]] as const).map(([k, label]) => (
        <Link key={k} href={`/messages?v=${k}`} className={v === k ? "on" : ""} aria-current={v === k ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );

  let body: React.ReactNode = null;

  if (v === "ch") {
    const mine = user.role === "owner" ? ROLE_KEYS.filter((r) => r !== "owner") : [user.role].filter(isRole);
    const channels = ["all", ...mine.map((r) => `role:${r}`)];
    const c = sp.c && channels.includes(sp.c) ? sp.c : "all";
    const rows = ((await db()`
      select m.id, m.body, m.created_at, u.name from messages m left join users u on u.id = m.author_id
      where m.channel = ${c} order by m.created_at desc limit 100`) as R[]).reverse();
    const mfiles = await attachmentsFor("message", rows.map((r) => r.id as string));
    await markRead(user.id, c);
    body = (
      <>
        <nav aria-label="Channels">
          {channels.map((x) => (
            <Link key={x} href={`/messages?v=ch&c=${encodeURIComponent(x)}`} className={x === c ? "on" : ""}>{chName(x)}</Link>
          ))}
        </nav>
        {c !== "all" && <p className="muted small">{m.onlyRole}</p>}
        {rows.length === 0 && <p className="muted">{m.empty}</p>}
        {rows.map((r) => <Entry key={r.id} who={r.name ?? "–"} at={r.created_at} text={r.body} lang={user.lang} files={mfiles.get(r.id) ?? []} />)}
        <form action={postMessage} className="card">
          <input type="hidden" name="channel" value={c} />
          <label htmlFor="body">{chName(c)}</label>
          <textarea id="body" name="body" required maxLength={2000} placeholder={m.placeholder} />
          {fileField}
          <p><button>{m.send}</button></p>
        </form>
      </>
    );
  }

  if (v === "dm") {
    const people = (await db()`select id, name, role from users where active and id <> ${user.id} order by name`) as R[];
    const sel = sp.u && UUID.test(sp.u) ? people.find((p) => p.id === sp.u) : undefined;
    const rows: R[] = sel
      ? ((await db()`
          select m.id, m.body, m.created_at, m.author_id, u.name from messages m left join users u on u.id = m.author_id
          where m.channel = 'dm' and ((m.author_id = ${user.id} and m.to_user = ${sel.id})
                                   or (m.author_id = ${sel.id} and m.to_user = ${user.id}))
          order by m.created_at desc limit 100`) as R[]).reverse()
      : [];
    const dfiles = await attachmentsFor("message", rows.map((r) => r.id as string));
    if (sel) await markRead(user.id, `dm:${sel.id}`);
    body = (
      <>
        <nav aria-label="People">
          {people.map((p) => (
            <Link key={p.id} href={`/messages?v=dm&u=${p.id}`} className={sel?.id === p.id ? "on" : ""}>
              {p.name} ({t(`role_${p.role}` as Key)})
            </Link>
          ))}
        </nav>
        {!sel && <p className="muted">{m.pickUser}</p>}
        {sel && (
          <>
            {rows.length === 0 && <p className="muted">{m.empty}</p>}
            {rows.map((r) => (
              <Entry key={r.id} who={r.author_id === user.id ? m.you : r.name ?? "–"} at={r.created_at} text={r.body} lang={user.lang} files={dfiles.get(r.id) ?? []} />
            ))}
            <form action={postMessage} className="card">
              <input type="hidden" name="channel" value="dm" />
              <input type="hidden" name="to" value={sel.id} />
              <label htmlFor="body">{sel.name}</label>
              <textarea id="body" name="body" required maxLength={2000} placeholder={m.placeholder} />
              {fileField}
              <p><button>{m.send}</button></p>
            </form>
          </>
        )}
      </>
    );
  }

  if (v === "th") {
    const tasks: R[] = levelFor(user.role, "tasks") >= 1
      ? ((await db()`select id, title from tasks where (${user.role !== "contractor"} or assignee_role = ${user.role})
                   order by (status = 'done'), created_at`) as R[])
      : [];
    const permits: R[] = levelFor(user.role, "permits") >= 1
      ? ((await db()`select id, name as title from permits order by pos`) as R[])
      : [];
    const k = sp.k === "task" || sp.k === "permit" ? sp.k : null;
    const list: R[] = k === "task" ? tasks : permits;
    const sel = k && sp.id && UUID.test(sp.id) ? list.find((x) => x.id === sp.id) : undefined;
    const rows: R[] = sel
      ? ((await db()`select c.id, c.body, c.created_at, u.name from comments c left join users u on u.id = c.author_id
                   where c.kind = ${k} and c.ref_id = ${sel.id} order by c.created_at limit 200`) as R[])
      : [];
    const cfiles = await attachmentsFor("comment", rows.map((r) => r.id as string));
    body = (
      <>
        <h2>{m.tasks}</h2>
        <nav aria-label="Tasks">
          {tasks.map((x) => (
            <Link key={x.id} href={`/messages?v=th&k=task&id=${x.id}`} className={sel?.id === x.id ? "on" : ""}>{x.title}</Link>
          ))}
        </nav>
        <h2>{m.permits}</h2>
        <nav aria-label="Permits">
          {permits.map((x) => (
            <Link key={x.id} href={`/messages?v=th&k=permit&id=${x.id}`} className={sel?.id === x.id ? "on" : ""}>{x.title}</Link>
          ))}
        </nav>
        {!sel && <p className="muted">{m.pickThread}</p>}
        {sel && k && (
          <>
            <h2>{sel.title}</h2>
            {rows.length === 0 && <p className="muted">{m.empty}</p>}
            {rows.map((r) => <Entry key={r.id} who={r.name ?? "–"} at={r.created_at} text={r.body} lang={user.lang} files={cfiles.get(r.id) ?? []} />)}
            <form action={postComment} className="card">
              <input type="hidden" name="kind" value={k} />
              <input type="hidden" name="ref" value={sel.id} />
              <textarea name="body" aria-label={m.placeholder} required maxLength={2000} placeholder={m.placeholder} />
              {fileField}
              <p><button>{m.send}</button></p>
            </form>
          </>
        )}
      </>
    );
  }

  return (
    <Shell user={user} active="messages">
      <h1>{m.nav}</h1>
      {tabs}
      {body}
    </Shell>
  );
}
