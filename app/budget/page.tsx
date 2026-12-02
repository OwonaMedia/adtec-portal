import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { levelFor } from "@/lib/roles";
import { translator, type Key } from "@/lib/i18n";
import { xaf } from "@/lib/format";
import { addBudget, removeBudget } from "@/app/actions";
import Shell from "@/components/Shell";
import ConfirmButton from "@/components/ConfirmButton";

export const dynamic = "force-dynamic";
const KINDS = ["estimate", "quote", "actual"];

export default async function BudgetPage() {
  const user = await requireUser("budget");
  const t = translator(user.lang);
  const canEdit = levelFor(user.role, "budget") >= 2;

  const rows = await db()`select id, category, description, amount_xaf, kind, note from budget_items order by category, created_at`;
  const totals = await db()`select kind, coalesce(sum(amount_xaf), 0) as sum from budget_items group by kind`;
  const sumOf = (k: string) => Number(totals.find((x) => x.kind === k)?.sum ?? 0);

  return (
    <Shell user={user} active="budget">
      <h1>{t("nav_budget")}</h1>
      <div className="grid2">
        {KINDS.map((k) => (
          <div className="card" key={k}>
            <div className="muted small">{t("total")} · {t(`k_${k}` as Key)}</div>
            <strong>{xaf(sumOf(k), user.lang)}</strong>
          </div>
        ))}
      </div>

      {canEdit && (
        <form action={addBudget} className="card">
          <div className="grid2">
            <div><label htmlFor="category">{t("category")}</label><input id="category" name="category" maxLength={100} /></div>
            <div>
              <label htmlFor="kind">{t("kind")}</label>
              <select id="kind" name="kind">{KINDS.map((k) => <option key={k} value={k}>{t(`k_${k}` as Key)}</option>)}</select>
            </div>
          </div>
          <label htmlFor="description">{t("description")}</label>
          <input id="description" name="description" required maxLength={300} />
          <div className="grid2">
            <div><label htmlFor="amount">{t("amount")}</label><input id="amount" name="amount" inputMode="numeric" required /></div>
            <div><label htmlFor="note">{t("note")}</label><input id="note" name="note" maxLength={500} /></div>
          </div>
          <p><button>{t("add")}</button></p>
        </form>
      )}

      {rows.length === 0 ? <p className="muted">{t("noEntries")}</p> : (
        <div className="scroll">
          <table>
            <thead>
              <tr><th>{t("category")}</th><th>{t("description")}</th><th>{t("kind")}</th><th>{t("amount")}</th>{canEdit && <th></th>}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.category}</td>
                  <td>{r.description}{r.note ? <div className="muted small">{r.note}</div> : null}</td>
                  <td>{t(`k_${r.kind}` as Key)}</td>
                  <td>{xaf(r.amount_xaf, user.lang)}</td>
                  {canEdit && (
                    <td>
                      <form action={removeBudget.bind(null, r.id)}>
                        <ConfirmButton className="danger" message={t("confirmRemove")}>{t("remove")}</ConfirmButton>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}
