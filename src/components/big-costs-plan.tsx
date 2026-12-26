"use client";

import { useState } from "react";
import { StatCard } from "@/components/page-parts";
import { SaveGoal, type CashAccount } from "@/components/save-goal";
import { groupByCategory, setAside } from "@/lib/big-costs";

export type CostRow = { id: string; date: string; description: string; category: string; amount: number; workspace: string };

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

export function BigCostsPlan({
  costs,
  months,
  currency,
  accounts,
  goalName,
  goalMonth,
  goalsHref,
}: {
  costs: CostRow[];
  months: number;
  currency: string;
  accounts: CashAccount[];
  goalName: string;
  goalMonth: string;
  goalsHref: string;
}) {
  const [off, setOff] = useState<Set<string>>(new Set());
  const chosen = costs.filter((c) => !off.has(c.id));
  const plan = setAside(chosen, months);
  const toggle = (ids: string[], on: boolean) =>
    setOff((s) => {
      const next = new Set(s);
      for (const id of ids) {
        if (on) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  return (
    <>
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6" aria-live="polite">
        <StatCard label="Set aside each month" value={full(plan.perMonth)} unit={currency} sub="If the next year is like the last" />
        <StatCard
          label="Ticked costs"
          value={full(plan.total)}
          unit={currency}
          sub={`${chosen.length} of ${costs.length} payments, over ${months} months of records`}
        />
        <StatCard
          label="Largest one"
          value={full(chosen[0]?.amount ?? 0)}
          unit={currency}
          sub={chosen[0] ? `${chosen[0].category}, ${chosen[0].date}` : "Nothing ticked"}
        />
      </section>

      {plan.perYear > 0 && (
        <section className="card-surface rounded-2xl p-5 mb-6">
          <h2 className="font-medium mb-1">Save for next year&apos;s</h2>
          <p className="text-xs text-ink-subtle mb-4">
            Makes a goal for a full year of the ticked costs. No money moves.
          </p>
          <SaveGoal
            name={goalName}
            amount={plan.perYear}
            month={goalMonth}
            note={`About ${full(plan.perMonth)} ${currency} a month, from ${chosen.length} big costs in the past year.`}
            accounts={accounts}
            currency={currency}
            goalsHref={goalsHref}
          />
        </section>
      )}

      <section className="mb-6">
        <h2 className="display text-xl mb-1">What they were</h2>
        <p className="text-xs text-ink-subtle mb-3">
          Untick anything that won&apos;t come again, or that someone paid you back for.
        </p>
        <div className="space-y-3">
          {groupByCategory(costs).map((g) => {
            const ids = g.costs.map((c) => c.id);
            const on = g.costs.filter((c) => !off.has(c.id));
            return (
              <details key={g.category} className="card-surface rounded-2xl p-4">
                <summary className="cursor-pointer text-sm">
                  <span className="font-medium">{g.category}</span>{" "}
                  <span className="text-ink-subtle">
                    {full(on.reduce((s, c) => s + c.amount, 0))} {currency}, {on.length} of {g.costs.length} ticked
                  </span>
                </summary>
                <button
                  className="text-xs underline text-ink-subtle hover:text-ink mt-3"
                  onClick={() => toggle(ids, on.length === 0)}
                >
                  {on.length === 0 ? "Tick all" : "Untick all"}
                </button>
                <ul className="mt-2">
                  {g.costs.map((c) => (
                    <li key={c.id} className="border-t">
                      <label className="flex items-center gap-3 py-2 text-sm">
                        <input
                          type="checkbox"
                          className="h-4 w-4 shrink-0"
                          checked={!off.has(c.id)}
                          onChange={(e) => toggle([c.id], e.target.checked)}
                        />
                        <span className="min-w-0 flex-1 break-words">
                          {c.description}
                          <span className="block text-xs text-ink-subtle">
                            {c.date} · {c.workspace}
                          </span>
                        </span>
                        <span className="whitespace-nowrap">{full(c.amount)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
        </div>
      </section>
    </>
  );
}
