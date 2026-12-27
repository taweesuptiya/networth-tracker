"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { followPrice, saveBalance, undoBalance, type BalanceChange } from "@/app/actions/balances";

export type BalanceRow = {
  id: string;
  name: string;
  owner: string;
  value: number;
  currency: string;
  checked: string;
  due: boolean;
  askUnits: boolean; // a fund whose price could update by itself
  guess: { value: number; text: string } | null;
};

const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const show = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

export function BalanceList({ rows }: { rows: BalanceRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<{ label: string; change: BalanceChange }[]>([]);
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
  const save = (r: BalanceRow, value: number, after?: () => void) =>
    run(async () => {
      const res = await saveBalance(r.id, r.value, value);
      if (res.change) {
        const label = value === r.value ? `${r.name}: checked, still ${show(value)}` : `${r.name}: ${show(r.value)} is now ${show(value)}`;
        // Only the newest change to a value can be undone.
        setDone((d) => [{ label, change: res.change! }, ...d.filter((x) => x.change.id !== r.id)]);
        after?.();
      }
      return res.error;
    });

  const follow = (r: BalanceRow, units: number) =>
    run(async () => {
      const res = await followPrice(r.id, r.value, units);
      if (res.change) {
        const label = `${r.name}: ${show(r.value)} is now ${show(res.value!)}, ${units.toLocaleString("en-US", { maximumFractionDigits: 4 })} units at ${res.price}. Its price updates by itself from here`;
        setDone((d) => [{ label, change: res.change! }, ...d.filter((x) => x.change.id !== r.id)]);
      }
      return res.error;
    });

  return (
    <div>
      {error && (
        <p role="alert" className="card-surface rounded-2xl p-4 mb-3 text-sm text-oxblood-bright">
          {error}
        </p>
      )}
      {done.length > 0 && (
        <ul className="card-surface rounded-2xl p-4 mb-3 text-sm space-y-2" aria-live="polite">
          {done.map((d) => (
            <li key={d.change.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words">{d.label}</span>
              <button
                className={plain}
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const res = await undoBalance(d.change);
                    if (!res.error) setDone((all) => all.filter((x) => x !== d));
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
      {rows.length === 0 && (
        <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">Nothing is typed in by hand. Every price updates by itself.</p>
      )}
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="card-surface rounded-2xl p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-medium break-words">{r.name}</p>
              <p className="metric text-lg">
                {show(r.value)} <span className="text-xs text-ink-subtle">{r.currency}</span>
              </p>
            </div>
            <p className="text-xs text-ink-subtle mt-1">
              {`${r.owner}, ${r.checked}. `}
              {r.due && <span className="text-oxblood-bright">Check this one</span>}
            </p>
            {r.guess && <p className="text-xs mt-1">{r.guess.text}</p>}
            <form
              className="flex flex-wrap items-end gap-3 mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                save(r, Number(new FormData(form).get("value")), () => form.reset());
              }}
            >
              <label className="text-xs text-ink-subtle">
                {`Now worth (${r.currency})`}
                <input
                  name="value"
                  type="number"
                  min="0"
                  step="any"
                  required
                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-40"
                />
              </label>
              <button className={primary} disabled={pending}>
                Save
              </button>
              {r.guess && (
                <button type="button" className={plain} disabled={pending} onClick={() => save(r, r.guess!.value)}>
                  {`Use ${show(r.guess.value)}`}
                </button>
              )}
              <button type="button" className={plain} disabled={pending} onClick={() => save(r, r.value)}>
                Still right
              </button>
            </form>
            {r.askUnits && (
              <form
                className="flex flex-wrap items-end gap-3 mt-3 pt-3 border-t"
                onSubmit={(e) => {
                  e.preventDefault();
                  follow(r, Number(new FormData(e.currentTarget).get("units")));
                }}
              >
                <label className="text-xs text-ink-subtle">
                  Or its units, from the fund&apos;s confirmation
                  <input
                    name="units"
                    type="number"
                    min="0"
                    step="any"
                    required
                    className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-40"
                  />
                </label>
                <button className={plain} disabled={pending}>
                  Follow its price
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
