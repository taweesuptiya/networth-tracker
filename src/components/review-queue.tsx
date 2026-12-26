"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { answerReview, undoReview, type Reviewed } from "@/app/actions/review";

export type QueueItem = {
  key: string;
  ask: string;
  name: string;
  workspace: string;
  countedAs: string;
  direction: string;
  txType: string;
  category: string | null;
  each: string;
  total: string;
  rows: { id: string; date: string }[];
  suggestion: { txType: string; category: string } | null;
  why: string;
  wait: boolean;
  canKeep: boolean;
  linked: boolean;
  categories: string[];
};

// A payment to or from someone else can be a loan, so these say what the
// choice does to the totals rather than only "my own account".
const KINDS: Record<string, { value: string; label: string }[]> = {
  debit: [
    { value: "expense", label: "Spending" },
    { value: "transfer", label: "Moved or lent (not spending)" },
    { value: "asset_buy", label: "Investment bought" },
    { value: "cc_payment", label: "Card bill" },
  ],
  credit: [
    { value: "income", label: "Income" },
    { value: "reimbursement", label: "Paid back to me" },
    { value: "transfer_in", label: "Moved in or a loan repaid (not income)" },
    { value: "asset_sell", label: "Investment sold" },
  ],
};
const kindLabel = (value: string) =>
  Object.values(KINDS)
    .flat()
    .find((k) => k.value === value)?.label ?? value;

const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm";
const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";

type Done = { key: string; label: string; rows: Reviewed[] };

export function ReviewQueue({ items, currency }: { items: QueueItem[]; currency: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [skipped, setSkipped] = useState<string[]>([]);
  const [done, setDone] = useState<Done[]>([]);
  const [draft, setDraft] = useState<{ key: string; txType: string; category: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const left = items.filter((i) => !skipped.includes(i.key));
  const item = left[0];
  const kinds = item ? (KINDS[item.direction] ?? []) : [];
  const now =
    item && draft?.key === item.key
      ? draft
      : {
          key: item?.key ?? "",
          txType: item?.suggestion?.txType ?? (kinds.some((k) => k.value === item?.txType) ? item!.txType : (kinds[0]?.value ?? "")),
          category: item?.suggestion?.category ?? item?.category ?? "",
        };

  const save = (i: QueueItem, txType: string, category: string | null, label: string) =>
    startTransition(async () => {
      setError(null);
      try {
        const res = await answerReview(
          i.rows.map((r) => ({
            id: r.id,
            was: { tx_type: i.txType, category: i.category },
            now: { tx_type: txType, category },
          }))
        );
        if (res.saved.length > 0)
          setDone((d) => [
            {
              key: `${i.key}-${Date.now()}`,
              label: `${i.name}, ${res.saved.length === 1 ? i.each : `${res.saved.length} payments of ${i.each}`} ${currency}: ${label}`,
              rows: res.saved,
            },
            ...d,
          ]);
        setError(res.error);
        router.refresh();
      } catch {
        setError("Couldn't save. Check your connection, refresh and try again.");
      }
    });
  const undo = (d: Done) =>
    startTransition(async () => {
      setError(null);
      try {
        const res = await undoReview(d.rows);
        setError(res.error);
        setDone((list) =>
          list.flatMap((x) => {
            if (x.key !== d.key) return [x];
            const rows = x.rows.filter((r) => !res.undone.includes(r.id));
            return rows.length > 0 ? [{ ...x, rows }] : [];
          })
        );
        router.refresh();
      } catch {
        setError("Couldn't undo. Check your connection, refresh and try again.");
      }
    });

  const many = !!item && item.rows.length > 1;
  return (
    <div className="max-w-3xl">
      {error && (
        <p role="alert" className="card-surface rounded-2xl p-4 mb-4 text-sm text-oxblood-bright">
          {error}
        </p>
      )}

      {items.length === 0 && (
        <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">Nothing to review. Every flagged row has an answer.</p>
      )}
      {items.length > 0 && !item && (
        <div className="card-surface rounded-2xl p-5 text-sm">
          <p className="mb-3">
            {`You skipped the ${items.length === 1 ? "last question" : `last ${items.length} questions`}. They stay flagged until you answer.`}
          </p>
          <button className={plain} onClick={() => setSkipped([])}>
            Go through them again
          </button>
        </div>
      )}

      {item && (
        <section aria-label="Question" className="card-surface rounded-2xl p-5 mb-4">
          <p className="text-xs text-ink-subtle mb-3">
            {left.length === 1 ? "Last question" : `${left.length} questions left`}
            {skipped.length > 0 && `, ${items.length - left.length} skipped`}
          </p>
          <h2 className="text-lg font-medium break-words">{item.ask}</h2>
          <div className="flex items-start justify-between gap-4 mt-3">
            <div className="min-w-0">
              <p className="text-sm break-words">{item.name}</p>
              <p className="text-xs text-ink-subtle mt-1">
                {item.workspace} · counted as {item.countedAs}
                {item.category ? `, ${item.category}` : ""}
              </p>
            </div>
            <p className="metric text-xl whitespace-nowrap">
              {item.total} <span className="text-xs text-ink-subtle">{currency}</span>
            </p>
          </div>
          <p className="text-xs text-ink-subtle mt-2">
            {many
              ? `${item.rows.length} payments of ${item.each}: ${item.rows.map((r) => r.date).join(", ")}. One answer covers them all.`
              : item.rows[0].date}
          </p>
          {item.why && <p className="text-sm mt-3">{item.why}</p>}
          {item.wait && (
            <p className="text-sm mt-1">
              <Link href="/coverage" className="underline hover:text-ink">
                See which statements are missing
              </Link>
            </p>
          )}

          <div className="flex flex-wrap gap-2 mt-4">
            {item.suggestion && (
              <button
                className={primary}
                disabled={pending}
                onClick={() =>
                  save(
                    item,
                    item.suggestion!.txType,
                    item.suggestion!.category,
                    `${kindLabel(item.suggestion!.txType)}, ${item.suggestion!.category}`
                  )
                }
              >
                Yes, {item.suggestion.category}
              </button>
            )}
            {(item.canKeep || item.linked) && (
              <button
                className={item.suggestion ? plain : primary}
                disabled={pending}
                onClick={() => save(item, item.txType, item.category, "right as it was")}
              >
                Right as it is
              </button>
            )}
            <button
              className={item.wait ? primary : plain}
              disabled={pending}
              onClick={() => setSkipped((s) => [...s, item.key])}
            >
              {item.wait ? "Leave it for now" : "Skip"}
            </button>
          </div>

          {!item.linked && (
            <form
              className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t"
              onSubmit={(e) => {
                e.preventDefault();
                save(item, now.txType, now.category.trim(), `${kindLabel(now.txType)}, ${now.category.trim()}`);
              }}
            >
              <span className="text-xs text-ink-subtle w-full">Something else:</span>
              <select
                aria-label="Kind of payment"
                className={`${field} max-w-full`}
                value={now.txType}
                onChange={(e) => setDraft({ ...now, txType: e.target.value })}
              >
                {kinds.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
              <input
                aria-label="Category"
                className={`${field} w-48`}
                list="review-categories"
                placeholder="Category"
                maxLength={60}
                value={now.category}
                onChange={(e) => setDraft({ ...now, category: e.target.value })}
              />
              <datalist id="review-categories">
                {item.categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <button className={plain} disabled={pending || !now.category.trim()}>
                Save
              </button>
            </form>
          )}
        </section>
      )}

      {done.length > 0 && (
        <section className="card-surface rounded-2xl p-4 text-sm" aria-live="polite">
          <h3 className="font-medium mb-2">Answered just now</h3>
          <ul className="space-y-2">
            {done.map((d) => (
              <li key={d.key} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words">{d.label}</span>
                <button className={plain} disabled={pending} onClick={() => undo(d)}>
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
