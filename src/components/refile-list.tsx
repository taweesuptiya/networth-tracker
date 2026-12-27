"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FirstRows } from "@/components/first-rows";
import { refileRows, undoRefile, type Refiling } from "@/app/actions/refile";

type Kind = { tx_type: string; category: string | null };
// Without a kind, each row keeps the one it has.
type To = { tx_type?: string; category: string };
export type RefileItem = {
  key: string;
  title: string;
  detail: string;
  amount: string;
  hint?: string;
  rows: { id: string; was: Kind }[];
  suggest?: boolean; // the first choice is the likely answer
  choices: { label: string; to: To }[];
  // Any category, typed. With `answers`, the typed name can be filed as more than one kind.
  other: { label: string; txType?: string; answers?: { label: string; txType: string }[] };
};

const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm";

// A list of rows that can be filed differently, each with undo.
export function RefileList({
  id,
  items,
  categories,
  currency,
  empty,
}: {
  id: string;
  items: RefileItem[];
  categories: string[];
  currency: string;
  empty: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ label: string; rows: Refiling[] }[]>([]);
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
  const file = (item: RefileItem, to: To) =>
    run(async () => {
      const res = await refileRows(item.rows.map((r) => ({ ...r, now: { tx_type: to.tx_type ?? r.was.tx_type, category: to.category } })));
      if (res.saved.length > 0) setDone((d) => [{ label: `${item.title}, now ${to.category.trim()}`, rows: res.saved }, ...d]);
      return res.error;
    });

  return (
    <div>
      <datalist id={`${id}-categories`}>
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      {error && (
        <p role="alert" className="card-surface rounded-2xl p-4 mb-3 text-sm text-oxblood-bright">
          {error}
        </p>
      )}
      {done.length > 0 && (
        <ul className="card-surface rounded-2xl p-4 mb-3 text-sm space-y-2" aria-live="polite">
          {done.map((d) => (
            <li key={`${d.rows[0].id}-${d.label}`} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words">{d.label}</span>
              <button
                className={plain}
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const res = await undoRefile(d.rows);
                    const back = new Set(res.saved.map((r) => r.id));
                    const left = d.rows.filter((r) => !back.has(r.id));
                    setDone((all) => all.flatMap((x) => (x !== d ? [x] : left.length > 0 ? [{ ...d, rows: left }] : [])));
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
      {items.length === 0 && <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">{empty}</p>}
      <FirstRows kind="cards" total={items.length}>
      <ul className="space-y-3">
        {items.map((item) => (
          <li key={item.key} className="card-surface rounded-2xl p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium break-words">{item.title}</p>
                <p className="text-xs text-ink-subtle mt-1 break-words">{item.detail}</p>
              </div>
              <p className="metric text-lg whitespace-nowrap">
                {item.amount} <span className="text-xs text-ink-subtle">{currency}</span>
              </p>
            </div>
            {item.hint && <p className="text-sm mt-3">{item.hint}</p>}
            <form
              className="flex flex-wrap items-center gap-2 mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (item.other.answers) return; // Enter can't choose between the answers
                file(item, { tx_type: item.other.txType, category: typed[item.key] ?? "" });
              }}
            >
              {item.choices.map((c, i) => (
                <button
                  key={c.label}
                  type="button"
                  className={i === 0 && item.suggest ? primary : plain}
                  disabled={pending}
                  onClick={() => file(item, c.to)}
                >
                  {c.label}
                </button>
              ))}
              <input
                aria-label={`${item.other.label}: ${item.title}`}
                placeholder={item.other.label}
                list={`${id}-categories`}
                maxLength={60}
                value={typed[item.key] ?? ""}
                onChange={(e) => setTyped((t) => ({ ...t, [item.key]: e.target.value }))}
                className={`${field} w-full sm:w-56`}
              />
              {typed[item.key]?.trim() &&
                (item.other.answers ? (
                  item.other.answers.map((a) => (
                    <button
                      key={a.label}
                      type="button"
                      className={plain}
                      disabled={pending}
                      onClick={() => file(item, { tx_type: a.txType, category: typed[item.key] ?? "" })}
                    >
                      {a.label}
                    </button>
                  ))
                ) : (
                  <button className={plain} disabled={pending}>
                    Save
                  </button>
                ))}
            </form>
          </li>
        ))}
      </ul>
      </FirstRows>
    </div>
  );
}
