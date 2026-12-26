"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { markBillPaid, undoBillPaid, type Settled } from "@/app/actions/bills";

export type BillCard = {
  key: string;
  ids: string[];
  title: string;
  owner: string;
  status: string;
  alert: boolean;
  text: string;
  amount: string;
  // The ways to settle it; the first is what the records point to.
  choices: { label: string; stillOwed: number; paidOn: string }[];
};

const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";

export function BillList({ bills, currency }: { bills: BillCard[]; currency: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<{ title: string; label: string; settled: Settled }[]>([]);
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

  return (
    <div>
      {error && (
        <p role="alert" className="card-surface rounded-2xl p-4 mb-4 text-sm text-oxblood-bright">
          {error}
        </p>
      )}
      {done.length > 0 && (
        <ul className="card-surface rounded-2xl p-4 mb-4 text-sm space-y-2" aria-live="polite">
          {done.map((d, i) => (
            <li key={d.settled.before[0].id + i} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Saved: {d.title}, {d.label.toLowerCase()}
              </span>
              <button
                className={plain}
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const res = await undoBillPaid(d.settled);
                    if (!res.error) setDone((list) => list.filter((x) => x !== d));
                    return res.error;
                  })
                }
              >
                Undo
              </button>
            </li>
          ))}
        </ul>
      )}
      {bills.length === 0 && (
        <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">No bills with a due date are saved.</p>
      )}
      <ul className="space-y-3">
        {bills.map((b) => (
          <li key={b.key} className="card-surface rounded-2xl p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium break-words">{b.title}</p>
                <p className="text-xs text-ink-subtle mt-1">
                  {b.owner} · <span className={b.alert ? "text-oxblood-bright" : ""}>{b.status}</span>
                </p>
              </div>
              <p className="metric text-lg whitespace-nowrap">
                {b.amount} <span className="text-xs text-ink-subtle">{currency}</span>
              </p>
            </div>
            <p className="text-sm mt-3">{b.text}</p>
            {b.choices.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {b.choices.map((c, i) => (
                  <button
                    key={c.label}
                    className={i === 0 ? primary : plain}
                    disabled={pending}
                    onClick={() =>
                      run(async () => {
                        const res = await markBillPaid(b.ids, c.stillOwed, c.paidOn);
                        if (res.settled) setDone((list) => [{ title: b.title, label: c.label, settled: res.settled! }, ...list]);
                        return res.error;
                      })
                    }
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
