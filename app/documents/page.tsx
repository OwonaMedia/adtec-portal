import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import { dateTime } from "@/lib/format";
import { addDocument, removeDocument } from "@/app/actions";
import { addDocumentFile } from "@/app/file-actions";
import Attach from "@/components/Attach";
import { ACCEPT, attachmentsFor, readFlash } from "@/lib/files";
import { errText, fileText } from "@/lib/file-text";
import Shell from "@/components/Shell";
import ConfirmButton from "@/components/ConfirmButton";

export const dynamic = "force-dynamic";
const KINDS = ["plan", "report", "permit", "photo", "contract", "other"];

export default async function DocumentsPage() {
  const user = await requireUser("documents");
  const t = translator(user.lang);
  const canEdit = levelFor(user.role, "documents") >= 2;
  const rows = await db()`
    select d.id, d.title, d.kind, d.url, d.version, d.note, d.created_at, d.uploaded_by, u.name as who
    from documents d left join users u on u.id = d.uploaded_by order by d.created_at desc`;

  const files = await attachmentsFor("document", rows.map((r) => r.id as string));
  const x = fileText(user.lang);
  const flash = await readFlash("document", "new");
  const flashText = flash ? errText(user.lang, flash) : null;

  return (
    <Shell user={user} active="documents">
      <h1>{t("nav_documents")}</h1>
      {canEdit && (
        <form action={addDocument} className="card">
          <label htmlFor="title">{t("title")}</label>
          <input id="title" name="title" required maxLength={200} />
          <div className="grid2">
            <div>
              <label htmlFor="kind">{t("docKind")}</label>
              <select id="kind" name="kind">{KINDS.map((k) => <option key={k} value={k}>{t(`dk_${k}` as Key)}</option>)}</select>
            </div>
            <div><label htmlFor="version">{t("version")}</label><input id="version" name="version" maxLength={50} /></div>
          </div>
          <label htmlFor="url">{t("url")}</label>
          <input id="url" name="url" type="url" required placeholder="https://" />
          <p className="muted small">{t("urlHint")}</p>
          <label htmlFor="note">{t("note")}</label>
          <input id="note" name="note" maxLength={500} />
          <p><button>{t("add")}</button></p>
        </form>
      )}
      {canEdit && (
        <form action={addDocumentFile} className="card">
          <h2>{x.docUpload}</h2>
          <label htmlFor="ftitle">{t("title")}</label>
          <input id="ftitle" name="title" required maxLength={200} />
          <div className="grid2">
            <div>
              <label htmlFor="fkind">{t("docKind")}</label>
              <select id="fkind" name="kind">{KINDS.map((k) => <option key={k} value={k}>{t(`dk_${k}` as Key)}</option>)}</select>
            </div>
            <div><label htmlFor="fversion">{t("version")}</label><input id="fversion" name="version" maxLength={50} /></div>
          </div>
          <label htmlFor="ffile">{x.file}</label>
          <input id="ffile" name="files" type="file" multiple accept={ACCEPT} required />
          <p className="muted small">{x.hint}</p>
          <label htmlFor="fnote">{t("note")}</label>
          <input id="fnote" name="note" maxLength={500} />
          {flashText && <p className="error" role="alert">{flashText}</p>}
          <p><button>{x.upload}</button></p>
        </form>
      )}
      {rows.length === 0 && <p className="muted">{t("noEntries")}</p>}
      {rows.map((r) => (
        <div className="card" key={r.id}>
          <div className="row">
            <strong>{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer nofollow">{r.title}</a> : r.title}</strong>
            <span className="badge">{t(`dk_${r.kind}` as Key)}</span>
          </div>
          <div className="muted small">
            {[r.version ? `${t("version")} ${r.version}` : null, r.who, dateTime(r.created_at, user.lang)].filter(Boolean).join(" · ")}
          </div>
          {r.note && <p>{r.note}</p>}
          <Attach items={files.get(r.id) ?? []} kind="document" id={r.id} back="/documents" canAdd={canEdit}
            userId={user.id} isOwner={user.role === "owner"} lang={user.lang} />
          {canEdit && (user.role === "owner" || r.uploaded_by === user.id) && (
            <form action={removeDocument.bind(null, r.id)}>
              <ConfirmButton className="danger" message={t("confirmRemove")}>{t("remove")}</ConfirmButton>
            </form>
          )}
        </div>
      ))}
    </Shell>
  );
}
