import { removeFile, uploadFiles } from "@/app/file-actions";
import { ACCEPT, readFlash, type Att, type Kind } from "@/lib/files";
import { errText, fileText } from "@/lib/file-text";
import type { Lang } from "@/lib/i18n";
import ConfirmButton from "./ConfirmButton";
import Tip from "./Tip";

export const fileSize = (n: number): string =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`;

// Nur Anzeige (z. B. unter Kommentaren und Nachrichten).
export function FileList({ items }: { items: Att[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="plain small">
      {items.map((a) => (
        <li key={a.id}>
          <a href={`/files/${a.id}`} target="_blank" rel="noopener noreferrer">{a.name}</a>{" "}
          <span className="muted">({fileSize(a.size)})</span>
        </li>
      ))}
    </ul>
  );
}

// Anhangsliste mit Upload und Löschen für einen bestehenden Eintrag.
export default async function Attach({
  items, kind, id, back, canAdd, userId, isOwner, lang,
}: {
  items: Att[]; kind: Kind; id: string; back: string; canAdd: boolean; userId: string; isOwner: boolean; lang: Lang;
}) {
  const x = fileText(lang);
  const code = await readFlash(kind, id);
  const err = code ? errText(lang, code) : null;
  if (items.length === 0 && !canAdd) return null;
  return (
    <div className="small">
      <div className="muted">{x.attachments}<Tip k="files" lang={lang} /></div>
      {items.length > 0 && (
        <ul className="plain">
          {items.map((a) => (
            <li key={a.id}>
              <a href={`/files/${a.id}`} target="_blank" rel="noopener noreferrer">{a.name}</a>{" "}
              <span className="muted">({fileSize(a.size)})</span>
              {(isOwner || a.uploaded_by === userId) && (
                <form action={removeFile.bind(null, a.id, back)} style={{ display: "inline", marginLeft: 8 }}>
                  <ConfirmButton className="danger" message={x.confirmRemove}>{x.remove}</ConfirmButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <form action={uploadFiles.bind(null, kind, id, back)} className="inline">
          <div>
            <label htmlFor={`f-${kind}-${id}`}>{x.add}</label>
            <input id={`f-${kind}-${id}`} name="files" type="file" multiple accept={ACCEPT} required />
          </div>
          <button className="secondary">{x.upload}</button>
        </form>
      )}
      {canAdd && <div className="muted">{x.hint}</div>}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}
