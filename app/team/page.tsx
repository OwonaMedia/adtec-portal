import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { INVITABLE, MATRIX, MODULE_KEYS, ROLE_KEYS } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import { dateTime } from "@/lib/format";
import { createInvitation, revokeInvitation, setUserActive } from "@/app/actions";
import { createReset } from "@/app/reset-actions";
import { resetText } from "@/lib/reset-text";
import Shell from "@/components/Shell";
import Tip from "@/components/Tip";
import ConfirmButton from "@/components/ConfirmButton";

export const dynamic = "force-dynamic";

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ new?: string; reset?: string }> }) {
  const user = await requireUser("team", 2);
  const t = translator(user.lang);
  const rt = resetText(user.lang);
  const sp = await searchParams;

  const token = sp.new ? (await cookies()).get("lw_newinvite")?.value : undefined;
  const host = (await headers()).get("host") ?? "";
  const link = token && /^[0-9a-f]{64}$/.test(token) ? `https://${host}/invite/${token}` : null;

  const rtoken = sp.reset ? (await cookies()).get("lw_newreset")?.value : undefined;
  const rlink = rtoken && /^[0-9a-f]{64}$/.test(rtoken) ? `https://${host}/reset/${rtoken}` : null;

  const invites = await db()`
    select id, role, label, expires_at, used_at, revoked_at from invitations order by created_at desc limit 50`;
  const users = await db()`select id, name, email, role, active, last_login_at from users order by created_at`;
  const log = await db()`
    select a.at, a.action, a.detail, u.name from audit_log a left join users u on u.id = a.user_id
    order by a.at desc limit 30`;

  return (
    <Shell user={user} active="team">
      <h1>{t("teamTitle")}</h1>

      {link && (
        <div className="notice" role="alert">
          <strong>{t("inviteCreated")}</strong>
          <code className="key">{link}</code>
          {t("inviteWarn")}
        </div>
      )}

      {rlink && (
        <div className="notice" role="alert">
          <strong>{rt.created}</strong>
          <code className="key">{rlink}</code>
        </div>
      )}

      <form action={createInvitation} className="card">
        <h2>{t("inviteCreate")}<Tip k="team_invite" lang={user.lang} /></h2>
        <div className="grid2">
          <div>
            <label htmlFor="role">{t("inviteRole")}</label>
            <select id="role" name="role">
              {INVITABLE.map((r) => <option key={r} value={r}>{t(`role_${r}` as Key)}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="days">{t("inviteDays")}</label>
            <input id="days" name="days" type="number" min={1} max={30} defaultValue={7} />
          </div>
        </div>
        <label htmlFor="label">{t("inviteLabel")}</label>
        <input id="label" name="label" maxLength={100} />
        <p className="muted small">{t("inviteWarn")}</p>
        <p><button>{t("inviteCreate")}</button></p>
      </form>

      <h2>{t("inviteList")}</h2>
      {invites.length === 0 ? <p className="muted">{t("noEntries")}</p> : (
        <div className="scroll"><table>
          <thead><tr><th>{t("inviteRole")}</th><th>{t("inviteLabel")}</th><th>{t("status")}</th><th>{t("expires")}</th><th></th></tr></thead>
          <tbody>
            {invites.map((i) => {
              const state = i.used_at ? t("used") : i.revoked_at ? t("revoked")
                : new Date(i.expires_at) < new Date() ? t("expires") : t("valid");
              const live = !i.used_at && !i.revoked_at && new Date(i.expires_at) >= new Date();
              return (
                <tr key={i.id}>
                  <td>{t(`role_${i.role}` as Key)}</td>
                  <td>{i.label ?? ""}</td>
                  <td>{state}</td>
                  <td>{dateTime(i.expires_at, user.lang)}</td>
                  <td>
                    {live && (
                      <form action={revokeInvitation.bind(null, i.id)}>
                        <ConfirmButton className="danger" message={t("revoke") + "?"}>{t("revoke")}</ConfirmButton>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}

      <h2>{t("usersTitle")}<Tip k="team_users" lang={user.lang} /></h2>
      <div className="scroll"><table>
        <thead><tr><th></th><th>{t("email")}</th><th>{t("inviteRole")}</th><th>{t("lastLogin")}</th><th></th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td>
              <td>{u.email}</td>
              <td>{t(`role_${u.role}` as Key)}</td>
              <td>{dateTime(u.last_login_at, user.lang)}</td>
              <td>
                {u.role !== "owner" && (
                  <form action={createReset.bind(null, u.id)}>
                    <button className="secondary">{rt.create}</button>
                  </form>
                )}
                {u.role !== "owner" && (
                  <form action={setUserActive.bind(null, u.id, !u.active)}>
                    <button className="secondary">{u.active ? t("deactivate") : t("activate")}</button>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>

      <h2>{t("rolesTitle")}<Tip k="team_roles" lang={user.lang} /></h2>
      <div className="scroll"><table>
        <thead>
          <tr><th></th>{MODULE_KEYS.map((m) => <th key={m}>{t(`nav_${m}` as Key)}</th>)}</tr>
        </thead>
        <tbody>
          {ROLE_KEYS.map((r) => (
            <tr key={r}>
              <th scope="row">{t(`role_${r}` as Key)}</th>
              {MODULE_KEYS.map((m) => <td key={m}>{t(`level_${MATRIX[r][m]}` as Key)}</td>)}
            </tr>
          ))}
        </tbody>
      </table></div>

      <h2>{t("auditTitle")}<Tip k="team_audit" lang={user.lang} /></h2>
      {log.length === 0 ? <p className="muted">{t("noEntries")}</p> : (
        <ul className="plain small">
          {log.map((l, i) => (
            <li key={i}>{dateTime(l.at, user.lang)} · {l.name ?? "–"} · {l.action}{l.detail ? ` (${l.detail})` : ""}</li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
