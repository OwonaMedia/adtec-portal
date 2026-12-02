import { acceptReset } from "@/app/reset-actions";
import { resetText } from "@/lib/reset-text";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { getT } from "@/lib/session";
import LangSwitch from "@/components/LangSwitch";

export const dynamic = "force-dynamic";

export default async function ResetPage({
  params, searchParams,
}: { params: Promise<{ token: string }>; searchParams: Promise<{ e?: string }> }) {
  const { token } = await params;
  const { e } = await searchParams;
  const { t, lang } = await getT();
  const r = resetText(lang);

  const valid = /^[0-9a-f]{64}$/.test(token)
    ? await db()`select u.name from password_resets pr join users u on u.id = pr.user_id
        where pr.token_hash = ${sha256(token)} and pr.used_at is null and pr.expires_at > now()
          and u.active and u.role <> 'owner'`
    : [];

  if (!valid.length) {
    return (
      <>
        <h1>{t("appName")}</h1>
        <p role="alert">{r.invalid}</p>
      </>
    );
  }

  const err = e === "password" ? r.tooShort : e === "invalid" ? r.invalid
    : e === "limit" ? r.limit : null;

  return (
    <>
      <div className="row">
        <h1>{r.title}</h1>
        <LangSwitch lang={lang} back={`/reset/${token}`} />
      </div>
      <p>{r.intro} <strong>{valid[0].name}</strong>.</p>
      <form action={acceptReset.bind(null, token)} className="card">
        <label htmlFor="password">{r.label}</label>
        <input id="password" name="password" type="password" autoComplete="new-password" required minLength={12} />
        {err && <p className="error" role="alert">{err}</p>}
        <p><button>{r.save}</button></p>
      </form>
    </>
  );
}
