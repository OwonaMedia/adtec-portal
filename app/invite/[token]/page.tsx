import { acceptInvite } from "@/app/actions";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { getT } from "@/lib/session";
import type { Key } from "@/lib/i18n";
import LangSwitch from "@/components/LangSwitch";

export const dynamic = "force-dynamic";

export default async function InvitePage({
  params, searchParams,
}: { params: Promise<{ token: string }>; searchParams: Promise<{ e?: string }> }) {
  const { token } = await params;
  const { e } = await searchParams;
  const { t, lang } = await getT();

  const valid = /^[0-9a-f]{64}$/.test(token)
    ? await db()`select role from invitations
        where token_hash = ${sha256(token)} and used_at is null and revoked_at is null and expires_at > now()`
    : [];

  if (!valid.length) {
    return (
      <>
        <h1>{t("appName")}</h1>
        <p role="alert">{t("inviteInvalid")}</p>
      </>
    );
  }

  const err =
    e === "name" ? t("errName") : e === "email" ? t("errEmail") : e === "password" ? t("errPassword")
    : e === "invalid" ? t("inviteInvalid") : e === "limit" ? t("loginLimit") : null;

  return (
    <>
      <div className="row">
        <h1>{t("acceptTitle")}</h1>
        <LangSwitch lang={lang} back={`/invite/${token}`} />
      </div>
      <p>{t("acceptIntro")} <strong>{t(`role_${valid[0].role}` as Key)}</strong>.</p>
      <form action={acceptInvite.bind(null, token)} className="card">
        <label htmlFor="name">{t("yourName")}</label>
        <input id="name" name="name" autoComplete="name" required maxLength={120} />
        <label htmlFor="email">{t("email")}</label>
        <input id="email" name="email" type="email" autoComplete="username" required />
        <label htmlFor="password">{t("passwordMin")}</label>
        <input id="password" name="password" type="password" autoComplete="new-password" required minLength={12} />
        <input type="hidden" name="lang" value={lang} />
        {err && <p className="error" role="alert">{err}</p>}
        <p><button>{t("createAccount")}</button></p>
      </form>
    </>
  );
}
