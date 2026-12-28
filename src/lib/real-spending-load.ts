import { HISTORY_MONTHS, fullMonths, planRows } from "@/lib/budget-plan";
import { settledDay } from "@/lib/late-month";
import { loadRecords } from "@/lib/records-load";
import { aggregateMonthly } from "@/lib/tx-rules";

// What one workspace really spends in a month: the same figure as on Budget
// ahead. Full months that are all saved, after money paid back, without rows
// that have no category. Null with no full month to go on.
export async function loadRealSpending(workspaceId: string): Promise<{ average: number; months: number } | null> {
  const { transactions, today } = await loadRecords();
  const [y, m] = today.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1 - HISTORY_MONTHS, 1)).toISOString().slice(0, 10);
  const history = transactions.filter(
    (t) => t.workspace_id === workspaceId && t.occurred_at >= from && t.occurred_at < `${today.slice(0, 7)}-01`
  );
  const { leftOut } = settledDay(history.filter((t) => t.tx_type === "expense"), today);
  const { months, average } = planRows({
    ahead: [],
    spent: aggregateMonthly(history.filter((t) => t.category?.trim()).map((t) => ({ ...t, principal_amount: null }))),
    recorded: fullMonths(history.map((t) => t.occurred_at)).filter((d) => !leftOut.includes(d)),
  });
  return months.length > 0 && average > 0 ? { average, months: months.length } : null;
}
