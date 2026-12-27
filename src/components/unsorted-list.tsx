"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { sortTransactions, undoSort, type Filed, type Filing } from "@/app/actions/sort";
import { FirstRows } from "@/components/first-rows";
import { SORT_TYPES } from "@/lib/unsorted";

export type SortRow = {
  id: string;
  date: string;
  name: string;
  workspace: string;
  countedAs: string;
  direction: string;
  amount: string;
  value: number;
  startType: string;
  categories: string[];
  suggestion: { txType: string; category: string; sure: boolean } | null;
  wait: boolean; // changing it now would make the totals wrong
  why: string;
  link: { href: string; label: string } | null;
};

const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm";
const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const typeLabel = (value: string) =>
  Object.values(SORT_TYPES)
    .flat()
    .find((t) => t.value === value)?.label ?? value;
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

export function UnsortedList({ rows, currency }: { rows: SortRow[]; currency: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [edits, setEdits] = useState<Record<string, { txType: string; category: string }>>({});
  const [done, setDone] = useState<(Filed & { name: string; amount: string })[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sure = rows.filter((r) => r.suggestion?.sure && !edits[r.id]);
  const groups = new Map<string, { count: number; total: number }>();
  for (const r of sure) {
    const key = `${typeLabel(r.suggestion!.txType)}, ${r.suggestion!.category}`;
    const g = groups.get(key) ?? { count: 0, total: 0 };
    groups.set(key, { count: g.count + 1, total: g.total + r.value });
  }

  const save = (filings: Filing[]) =>
    startTransition(async () => {
      setError(null);
      setConfirming(false);
      try {
        const res = await sortTransactions(filings);
        const byId = new Map(rows.map((r) => [r.id, r]));
        setDone((d) => [
          ...res.filed.map((f) => ({ ...f, name: byId.get(f.id)?.name ?? "", amount: byId.get(f.id)?.amount ?? "" })),
          ...d,
        ]);
        setError(res.error);
        router.refresh();
      } catch {
        setError("Couldn't save. Check your connection, refresh and try again.");
      }
    });
  const undo = (f: Filed) =>
    startTransition(async () => {
      setError(null);
      try {
        const res = await undoSort(f);
        if (res.error) setError(res.error);
        else setDone((d) => d.filter((x) => x.id !== f.id));
        router.refresh();
      } catch {
        setError("Couldn't undo. Check your connection, refresh and try again.");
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
        <div className="card-surface rounded-2xl p-4 mb-4 text-sm" aria-live="polite">
          <h3 className="font-medium mb-2">Sorted just now</h3>
          <ul className="space-y-2">
            {done.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words">
                  {f.name}, {f.amount} {currency}: {typeLabel(f.txType)}, {f.category}
                </span>
                <button className={plain} disabled={pending} onClick={() => undo(f)}>
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sure.length > 1 && (
        <div className="card-surface rounded-2xl p-4 mb-4 text-sm">
          {confirming ? (
            <>
              <p className="mb-2">This will file:</p>
              <ul className="list-disc pl-5 mb-3">
                {[...groups].map(([key, g]) => (
                  <li key={key}>
                    {g.count} {g.count === 1 ? "row" : "rows"} as {key} ({full(g.total)} {currency})
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <button
                  className={primary}
                  disabled={pending}
                  onClick={() =>
                    save(
                      sure.map((r) => ({ id: r.id, txType: r.suggestion!.txType, category: r.suggestion!.category }))
                    )
                  }
                >
                  Save {sure.length} rows
                </button>
                <button className={plain} disabled={pending} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{sure.length} rows match ones you sorted before.</span>
              <button className={primary} disabled={pending} onClick={() => setConfirming(true)}>
                Accept all {sure.length}
              </button>
            </div>
          )}
        </div>
      )}

      {rows.length === 0 && (
        <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">Everything has a category.</p>
      )}
      <FirstRows kind="list" total={rows.length} openAll={confirming}>
      <ul className="space-y-3">
        {rows.map((r) => {
          const now = edits[r.id] ?? {
            txType: r.suggestion?.txType ?? r.startType,
            category: r.suggestion?.category ?? "",
          };
          const change = (patch: Partial<typeof now>) => setEdits((e) => ({ ...e, [r.id]: { ...now, ...patch } }));
          const accepts =
            !!r.suggestion && now.txType === r.suggestion.txType && now.category === r.suggestion.category;
          return (
            <li key={r.id} className="card-surface rounded-2xl p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium break-words">{r.name}</p>
                  <p className="text-xs text-ink-subtle mt-1">
                    {r.date} · {r.workspace} · counted as {r.countedAs}
                  </p>
                </div>
                <p className="metric text-lg whitespace-nowrap">
                  {r.amount} <span className="text-xs text-ink-subtle">{currency}</span>
                </p>
              </div>
              <p className="text-sm mt-3">
                {r.why}{" "}
                {r.link && (
                  <Link href={r.link.href} className="underline hover:text-ink">
                    {r.link.label}
                  </Link>
                )}
              </p>
              <form
                className="flex flex-wrap items-center gap-2 mt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  save([{ id: r.id, ...now }]);
                }}
              >
                <select
                  aria-label={`Kind of payment for ${r.name}`}
                  className={field}
                  value={now.txType}
                  onChange={(e) => change({ txType: e.target.value })}
                >
                  {(SORT_TYPES[r.direction] ?? []).map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={`Category for ${r.name}`}
                  className={`${field} w-48`}
                  list={`cat-${r.id}`}
                  placeholder="Category"
                  maxLength={60}
                  value={now.category}
                  onChange={(e) => change({ category: e.target.value })}
                />
                <datalist id={`cat-${r.id}`}>
                  {r.categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                <button className={r.wait ? plain : primary} disabled={pending || !now.category.trim()}>
                  {accepts ? "Accept" : "Save"}
                </button>
              </form>
            </li>
          );
        })}
      </ul>
      </FirstRows>
    </div>
  );
}
