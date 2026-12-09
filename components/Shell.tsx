import Link from "next/link";
import { logout } from "@/app/actions";
import { MODULE_KEYS, levelFor, type ModuleKey } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import type { User } from "@/lib/session";
import LangSwitch from "./LangSwitch";
import Unread from "./Unread";
import Tip from "./Tip";
import MoreButton from "./MoreButton";

const HREF: Record<ModuleKey, string> = {
  overview: "/dashboard", tasks: "/tasks", permits: "/permits", budget: "/budget",
  risks: "/risks", diary: "/diary", documents: "/documents", team: "/team", codes: "/codes", my: "/my",
};

const MENU_CSS = `
.top { position: sticky; top: 0; z-index: 50; background: var(--bg); padding-top: 8px; }
.menu { margin: 8px 0; }
.menu summary { list-style: none; cursor: pointer; display: inline-block; padding: 8px 14px; border: 1px solid var(--accent);
  border-radius: 8px; color: var(--accent); font-weight: 600; user-select: none; }
.menu summary::-webkit-details-marker { display: none; }
.menu[open] summary { background: var(--accent); color: var(--accent-ink); }
.menu nav { flex-direction: column; gap: 0; margin: 6px 0 0; border: 1px solid var(--line); border-radius: 10px; background: var(--card); overflow-y: auto; max-height: 60vh; }
.menu nav a { padding: 12px 14px; border-bottom: 1px solid var(--line); }
.menu nav a:last-child { border-bottom: 0; }
.menu nav a.on { background: var(--bg); border-bottom-color: var(--line); }
.tabbar { display: none; }
@media (max-width: 700px) {
  .menu summary { display: none; }
  .menu:not([open]) { margin: 0; }
  .tabbar { display: flex; position: fixed; left: 0; right: 0; bottom: 0; z-index: 60; background: var(--card);
    border-top: 1px solid var(--line); padding: 4px 4px calc(4px + env(safe-area-inset-bottom)); justify-content: space-around; }
  .tabbar a, .tabbar button.tab { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; min-height: 52px;
    padding: 6px 2px; border: 0; border-radius: 10px; background: transparent; color: var(--muted); text-decoration: none;
    font-size: 20px; line-height: 1; font-weight: 400; }
  .tabbar small { font-size: .68rem; }
  .tabbar a.on { color: var(--accent); font-weight: 700; background: var(--bg); }
}
`;

export default function Shell({
  user, active, children,
}: { user: User; active: ModuleKey | "messages" | "guide" | "chat" | "account" | "content" | "site"; children: React.ReactNode }) {
  const t = translator(user.lang);
  const back = active === "messages" ? "/messages"
    : active === "guide" ? "/guide"
    : active === "chat" ? "/chat"
    : active === "account" ? "/account"
    : active === "content" ? "/content"
    : active === "site" ? "/site"
    : HREF[active];
  return (
    <>
      <style>{MENU_CSS}</style>
      <header className="top">
        <div className="row">
          <strong>{t("appName")}</strong>
          <div className="row">
            <LangSwitch lang={user.lang} back={back} />
            <form action={logout}><button className="secondary">{t("signOut")}</button></form>
          </div>
        </div>
        <details className="menu">
          <summary aria-label="Menu"><span aria-hidden="true">&#9776;</span> Menu{user.role !== "client" && <Unread userId={user.id} role={user.role} />}</summary>
          <nav aria-label="Main">
            {MODULE_KEYS.filter((m) => levelFor(user.role, m) >= 1).map((m) => (
              <Link key={m} href={HREF[m]} aria-current={m === active ? "page" : undefined} className={m === active ? "on" : ""}>
                {t(`nav_${m}` as Key)}
              </Link>
            ))}
            {["owner", "director", "marketer"].includes(user.role) && (
              <Link href="/content" aria-current={active === "content" ? "page" : undefined} className={active === "content" ? "on" : ""}>
                {user.lang === "fr" ? "Contenus" : "Content"}
              </Link>
            )}
            {user.role === "owner" && (
              <Link href="/site" aria-current={active === "site" ? "page" : undefined} className={active === "site" ? "on" : ""}>
                {user.lang === "fr" ? "Site web" : "Website"}
              </Link>
            )}
            {user.role !== "client" && (
              <Link href="/messages" aria-current={active === "messages" ? "page" : undefined} className={active === "messages" ? "on" : ""}>
                Messages<Unread userId={user.id} role={user.role} />
              </Link>
            )}
            <Link href="/chat" aria-current={active === "chat" ? "page" : undefined} className={active === "chat" ? "on" : ""}>Chat</Link>
          </nav>
        </details>
        <div className="muted small">{user.name} · {t(`role_${user.role}` as Key)} · <Link href="/account">{user.lang === "fr" ? "Mon compte" : "Account"}</Link><Tip k={active} lang={user.lang} /></div>
      </header>
      {children}
      <nav className="tabbar" aria-label="Quick">
        {(["overview", "tasks"] as const).filter((m) => levelFor(user.role, m) >= 1).map((m) => (
          <Link key={m} href={HREF[m]} className={m === active ? "on" : ""} aria-current={m === active ? "page" : undefined}>
            <span aria-hidden="true">{m === "overview" ? "\u2302" : "\u2713"}</span><small>{t(`nav_${m}` as Key)}</small>
          </Link>
        ))}
        {user.role !== "client" && (
          <Link href="/messages" className={active === "messages" ? "on" : ""} aria-current={active === "messages" ? "page" : undefined}>
            <span aria-hidden="true">&#9993;<Unread userId={user.id} role={user.role} /></span><small>Messages</small>
          </Link>
        )}
        <MoreButton label="Menu" />
      </nav>
    </>
  );
}
