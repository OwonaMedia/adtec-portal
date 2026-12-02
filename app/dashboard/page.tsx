import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { levelFor, MATRIX, type RoleKey } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import Shell from "@/components/Shell";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const user = await requireUser("overview");
  const t = translator(user.lang);
  const role = user.role as RoleKey;

  const openTasks = levelFor(role, "tasks") >= 1
    ? Number((await db()`select count(*)::int as n from tasks
        where status <> 'done' and (${role !== "contractor"} or assignee_role = ${role})`)[0].n)
    : null;
  const openPermits = levelFor(role, "permits") >= 1
    ? Number((await db()`select count(*)::int as n from permits where status <> 'approved'`)[0].n)
    : null;
  const openRisks = levelFor(role, "risks") >= 1
    ? Number((await db()`select count(*)::int as n from risks where status = 'open'`)[0].n)
    : null;
  const rights = MATRIX[role];

  return (
    <Shell user={user} active="overview">
      <h1>{t("appName")}</h1>
      <p className="muted">{t("tagline")}</p>

      <div className="grid2">
        {openTasks !== null && (
          <Link href="/tasks" className="card"><strong>{openTasks}</strong> {t("nav_tasks")} ({t("st_open")})</Link>
        )}
        {openPermits !== null && (
          <Link href="/permits" className="card"><strong>{openPermits}</strong> {t("nav_permits")} ({t("pm_todo")})</Link>
        )}
        {openRisks !== null && (
          <Link href="/risks" className="card"><strong>{openRisks}</strong> {t("nav_risks")} ({t("rs_open")})</Link>
        )}
      </div>

      <div className="card">
        <h2>{t("yourRole")}: {t(`role_${role}` as Key)}</h2>
        <ul className="plain">
          {(Object.keys(rights) as (keyof typeof rights)[]).filter((m) => rights[m] > 0).map((m) => (
            <li key={m}>{t(`nav_${m}` as Key)}: {t(`level_${rights[m]}` as Key)}</li>
          ))}
        </ul>
      </div>
      <p className="muted small">{t("ovNote")}</p>
    </Shell>
  );
}
