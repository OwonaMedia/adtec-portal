import { redirect } from "next/navigation";
import { login } from "@/app/actions";
import { currentUser, getT } from "@/lib/session";
import LangSwitch from "@/components/LangSwitch";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  if (await currentUser()) redirect("/dashboard");
  const { e } = await searchParams;
  const { t, lang } = await getT();
  return (
    <>
      <div className="row">
        <h1>{t("appName")}</h1>
        <LangSwitch lang={lang} back="/login" />
      </div>
      <p className="muted">{t("tagline")}</p>
      <form action={login} className="card">
        <h2>{t("loginTitle")}</h2>
        <label htmlFor="email">{t("email")}</label>
        <input id="email" name="email" type="email" autoComplete="username" required />
        <label htmlFor="password">{t("password")}</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        {e === "bad" && <p className="error" role="alert">{t("loginBad")}</p>}
        {e === "limit" && <p className="error" role="alert">{t("loginLimit")}</p>}
        <p><button>{t("signIn")}</button></p>
      </form>
      <p className="muted small">{t("inviteOnly")}</p>
    </>
  );
}
