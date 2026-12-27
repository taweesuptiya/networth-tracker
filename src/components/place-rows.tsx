"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FirstRows } from "@/components/first-rows";
import { placeRows, undoPlace } from "@/app/actions/place";

export type PlaceBatch = {
  key: string;
  title: string;
  why: string;
  accountId: string | null;
  rows: { id: string; text: string; amount: number }[];
};
export type AccountChoice = { id: string; name: string };

const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const rowsText = (n: number) => `${full(n)} ${n === 1 ? "row" : "rows"}`;

export function PlaceRows({ batches, accounts, currency }: { batches: PlaceBatch[]; accounts: AccountChoice[]; currency: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [off, setOff] = useState<Set<string>>(new Set()); // rows unticked by hand
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ ids: string[]; account: AccountChoice }[]>([]);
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
  const tick = (ids: string[], on: boolean) =>
    setOff((s) => {
      const next = new Set(s);
      for (const id of ids) {
        if (on) next.delete(id);
        else next.add(id);
      }
      return next;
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
            <li key={d.ids[0]} className="flex flex-wrap items-center justify-between gap-2">
              <span>{`${rowsText(d.ids.length)} now in ${d.account.name}`}</span>
              <button
                className={plain}
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const res = await undoPlace(d.ids, d.account.id);
                    const left = d.ids.filter((id) => !res.moved.includes(id));
                    setDone((all) => all.flatMap((x) => (x !== d ? [x] : left.length > 0 ? [{ ...d, ids: left }] : [])));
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
      {batches.length === 0 && (
        <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">Every row has an account.</p>
      )}
      <FirstRows kind="list" total={batches.length}>
      <ul className="space-y-3">
        {batches.map((b) => {
          const picked = b.rows.filter((r) => !off.has(r.id));
          const account = accounts.find((a) => a.id === (chosen[b.key] ?? b.accountId));
          return (
            <li key={b.key} className="card-surface rounded-2xl p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-sm font-medium">{b.title}</h3>
                  <p className="text-xs text-ink-subtle mt-1">{b.why}</p>
                </div>
                <p className="metric text-lg whitespace-nowrap">
                  {full(b.rows.reduce((s, r) => s + r.amount, 0))} <span className="text-xs text-ink-subtle">{currency}</span>
                </p>
              </div>
              <details className="mt-3 text-sm" open={!b.accountId && b.rows.length <= 8}>
                <summary className="cursor-pointer text-ink-subtle">{`${picked.length} of ${rowsText(b.rows.length)} ticked`}</summary>
                <div className="flex gap-2 my-2">
                  <button className={plain} onClick={() => tick(b.rows.map((r) => r.id), true)}>
                    Tick all
                  </button>
                  <button className={plain} onClick={() => tick(b.rows.map((r) => r.id), false)}>
                    Untick all
                  </button>
                </div>
                <ul className="max-h-80 overflow-y-auto">
                  {b.rows.map((r) => (
                    <li key={r.id} className="border-t first:border-t-0">
                      <label className="flex items-start gap-3 py-2">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={!off.has(r.id)}
                          onChange={(e) => tick([r.id], e.target.checked)}
                        />
                        <span className="min-w-0 flex-1 break-words">{r.text}</span>
                        <span className="tabular whitespace-nowrap">{full(r.amount)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </details>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <select
                  aria-label={`Account for: ${b.title}`}
                  value={chosen[b.key] ?? b.accountId ?? ""}
                  onChange={(e) => setChosen((c) => ({ ...c, [b.key]: e.target.value }))}
                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm"
                >
                  <option value="">Choose an account</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <button
                  className={primary}
                  disabled={pending || !account || picked.length === 0}
                  onClick={() =>
                    account &&
                    run(async () => {
                      const res = await placeRows(picked.map((r) => r.id), account.id);
                      if (res.moved.length > 0) setDone((d) => [{ ids: res.moved, account }, ...d]);
                      return res.error;
                    })
                  }
                >
                  {`Put ${rowsText(picked.length)} there`}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      </FirstRows>
    </div>
  );
}
