import Shell from "@/components/Shell";
import { currentUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { changePassword } from "./actions";

const L = {
  en: { h: "My account", cur: "Current password", nw: "New password (min. 12 characters)", again: "Repeat new password", save: "Change password", ok: "Password changed. Other devices were signed out.",
    e: { current: "Current password is wrong.", password: "New password must be 12–200 characters.", match: "The new passwords do not match.", same: "Choose a different password.", limit: "Too many attempts. Try again later." } as Record<string, string> },
  fr: { h: "Mon compte", cur: "Mot de passe actuel", nw: "Nouveau mot de passe (12 caractères min.)", again: "Répéter le nouveau mot de passe", save: "Changer le mot de passe", ok: "Mot de passe modifié. Les autres appareils ont été déconnectés.",
    e: { current: "Mot de passe actuel incorrect.", password: "Le nouveau mot de passe doit comporter 12 à 200 caractères.", match: "Les mots de passe ne correspondent pas.", same: "Choisissez un autre mot de passe.", limit: "Trop de tentatives. Réessayez plus tard." } as Record<string, string> },
};

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const T = L[user.lang];
  const sp = await searchParams;
  return (
    <Shell user={user} active="account">
      <h1>{T.h}</h1>
      <p className="muted">{user.email}</p>
      {sp.ok && <p role="status">{T.ok}</p>}
      {sp.e && <p role="alert">{T.e[sp.e] ?? ""}</p>}
      <form action={changePassword} className="card">
        <label>{T.cur}<input name="current" type="password" autoComplete="current-password" required /></label>
        <label>{T.nw}<input name="next" type="password" autoComplete="new-password" required minLength={12} maxLength={200} /></label>
        <label>{T.again}<input name="again" type="password" autoComplete="new-password" required minLength={12} maxLength={200} /></label>
        <button>{T.save}</button>
      </form>
    </Shell>
  );
}
