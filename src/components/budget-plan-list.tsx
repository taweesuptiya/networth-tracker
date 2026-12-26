"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setBudgetLine, undoBudgetLine, type PlanChange } from "@/app/actions/budget-plan";
import type { PlanRow } from "@/lib/budget-plan";

const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

export function BudgetPlanList({ workspaceId, rows, currency }: { workspaceId: string; rows: PlanRow[]; currency: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<{ label: string; change: PlanChange }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const run = (work: () => Promise<string | null>) =>
    startTransition(async () => {
      setError(null);
      try {
        setError(await work());
        router.refresh();
      } catch {
        setError("Couldn't save. Check your connection, refresh and try again.");
      }
    });
  const save = (r: PlanRow, amount: number, name: string) =>
    run(async () => {
      const res = await setBudgetLine({ workspaceId, label: r.label, shown: r.budget, amount, name });
      if (res.change)
        setDone((d) => [
          { label: name !== r.label ? `${r.label} is now called ${name}` : `${r.label}: ${full(amount)} a month`, change: res.change! },
          ...d,
        ]);
      return res.error;
    });

  const card = (r: PlanRow) => (
    <li key={r.label} className="card-surface rounded-2xl p-4">
      <p className="text-sm font-medium break-words">{r.label}</p>
      <p className="text-sm mt-1">
        {`${r.varies ? "Budget changes by month" : r.budget == null ? "No budget" : `Budget ${full(r.budget)}`}, spent ${full(r.average)} a month on average`}
      </p>
      <p className="text-xs text-ink-subtle mt-1">{`${full(r.usual)} in a usual month`}</p>
      {r.rename && (
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <p className="text-xs flex-1 basis-56">
            {`You file this spending as ${r.rename}, so this line is never compared with it. The spending above is ${r.rename}.`}
          </p>
          <button className={primary} disabled={pending || r.varies} onClick={() => save(r, r.budget ?? 0, r.rename!)}>
            {`Call it ${r.rename}`}
          </button>
        </div>
      )}
      {r.varies ? (
        <p className="text-xs text-ink-subtle mt-3">Change this one on Projection.</p>
      ) : (
        <form
          key={`${r.budget}`}
          className="flex flex-wrap items-end gap-3 mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            save(r, Number(new FormData(e.currentTarget).get("amount")), r.label);
          }}
        >
          <label className="text-xs text-ink-subtle">
            {`New budget a month (${currency})`}
            <input
              name="amount"
              type="number"
              min="0"
              step="any"
              required
              defaultValue={r.off ? r.suggest : (r.budget ?? r.suggest)}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-40"
            />
          </label>
          <button className={plain} disabled={pending}>
            {r.budget == null ? "Add to budget" : "Save"}
          </button>
        </form>
      )}
    </li>
  );
  const look = rows.filter((r) => r.off || r.rename);
  const fine = rows.filter((r) => !r.off && !r.rename);

  return (
    <div>
      {error && (
        <p role="alert" className="card-surface rounded-2xl p-4 mb-3 text-sm text-oxblood-bright">
          {error}
        </p>
      )}
      {done.length > 0 && (
        <ul className="card-surface rounded-2xl p-4 mb-6 text-sm space-y-2" aria-live="polite">
          {done.map((d, i) => (
            <li key={done.length - i} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words">{d.label}</span>
              {/* Each change builds on the one before, so undo the newest first. */}
              {i === 0 && (
                <button
                  className={plain}
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      const res = await undoBudgetLine(d.change);
                      if (!res.error) setDone((all) => all.filter((x) => x !== d));
                      return res.error;
                    })
                  }
                >
                  Undo
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <section className="mb-8">
        <h2 className="display text-xl mb-3">Look at these</h2>
        {look.length === 0 ? (
          <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">Every line is close to what you spend.</p>
        ) : (
          <ul className="space-y-3">{look.map(card)}</ul>
        )}
      </section>
      {fine.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm mb-3">{`${fine.length} ${fine.length === 1 ? "line is" : "lines are"} close enough`}</summary>
          <ul className="space-y-3">{fine.map(card)}</ul>
        </details>
      )}
    </div>
  );
}
