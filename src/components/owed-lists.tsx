"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveBorrowed, saveGift, savePaidBack, saveRepayDate, saveRepayment, undoOwed, type OwedChange } from "@/app/actions/owed";

export type AskRow = { id: string; amount: string; detail: string; person: string; canRepay: { id: string; label: string }[] };
export type LoanRow = { id: string; kind: "debt" | "asset"; name: string; owner: string; left: string; detail: string; plan?: { balance: number; saved: string | null } };

const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-44 max-w-full";

export function OwedLists({ ask, owe, owed, currency, today }: { ask: AskRow[]; owe: LoanRow[]; owed: LoanRow[]; currency: string; today: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<{ label: string; change: OwedChange }[]>([]);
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
  const save = (label: string, work: () => Promise<{ change: OwedChange | null; error: string | null }>) =>
    run(async () => {
      const res = await work();
      if (res.change) setDone((d) => [{ label, change: res.change! }, ...d]);
      return res.error;
    });

  const loans = (rows: LoanRow[], button: string, empty: string) =>
    rows.length === 0 ? (
      <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">{empty}</p>
    ) : (
      <ul className="space-y-3">
        {rows.map((l) => (
          <li key={l.id} className="card-surface rounded-2xl p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-medium break-words">{l.name}</p>
              <p className="metric text-lg">
                {l.left} <span className="text-xs text-ink-subtle">{currency}</span>
              </p>
            </div>
            <p className="text-xs text-ink-subtle mt-1">{`${l.owner}, ${l.detail}`}</p>
            <form
              className="flex flex-wrap items-end gap-3 mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const paid = Number(new FormData(form).get("paid"));
                save(`${l.name}: ${paid.toLocaleString("en-US")} paid`, async () => {
                  const res = await saveRepayment(l.kind, l.id, paid);
                  if (res.change) form.reset();
                  return res;
                });
              }}
            >
              <label className="text-xs text-ink-subtle">
                {`Amount paid back (${currency})`}
                <input name="paid" type="number" min="0.01" step="any" required className={field} />
              </label>
              <button className={plain} disabled={pending}>
                {button}
              </button>
            </form>
            {l.plan && (
              <form
                key={`${l.plan.balance}`}
                className="flex flex-wrap items-end gap-3 mt-3 pt-3 border-t"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  const day = String(data.get("day"));
                  const amount = Number(data.get("amount"));
                  save(`${l.name}: ${amount.toLocaleString("en-US")} planned for ${day}`, () => saveRepayDate(l.id, day, amount));
                }}
              >
                <p className="text-sm w-full">
                  {l.plan.saved ?? "No repayment date, so your cash forecast leaves this out."}
                </p>
                <label className="text-xs text-ink-subtle">
                  Pay back on
                  <input name="day" type="date" min={today} required className={field} />
                </label>
                <label className="text-xs text-ink-subtle">
                  {`Amount then (${currency})`}
                  <input name="amount" type="number" min="0.01" max={l.plan.balance} step="any" required defaultValue={l.plan.balance} className={field} />
                </label>
                <button className={plain} disabled={pending}>
                  {l.plan.saved ? "Change date" : "Add to forecast"}
                </button>
                {l.plan.saved && (
                  <button
                    type="button"
                    className={plain}
                    disabled={pending}
                    onClick={() => save(`${l.name}: repayment date removed`, () => saveRepayDate(l.id, null, 0))}
                  >
                    Remove date
                  </button>
                )}
              </form>
            )}
          </li>
        ))}
      </ul>
    );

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
              {/* Later changes may build on earlier ones, so undo the newest first. */}
              {i === 0 && (
                <button
                  className={plain}
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      const res = await undoOwed(d.change);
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
      {ask.length > 0 && (
        <section className="mb-8">
          <h2 className="display text-xl mb-3">What was this money?</h2>
          <ul className="space-y-3">
            {ask.map((a) => (
              <li key={a.id} className="card-surface rounded-2xl p-4">
                <p className="text-sm font-medium">
                  {a.amount} {currency}
                </p>
                <p className="text-xs text-ink-subtle mt-1 break-words">{a.detail}</p>
                <form
                  className="flex flex-wrap items-end gap-3 mt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const lender = String(new FormData(e.currentTarget).get("lender") ?? "");
                    save(`${a.amount} saved as a loan from ${lender}`, () => saveBorrowed(a.id, lender));
                  }}
                >
                  <label className="text-xs text-ink-subtle">
                    From
                    <input name="lender" required maxLength={80} defaultValue={a.person} className={field} />
                  </label>
                  <button className={primary} disabled={pending}>
                    I borrowed it
                  </button>
                  {a.canRepay.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={plain}
                      disabled={pending}
                      onClick={() => save(`${a.amount} taken off ${r.label}`, () => savePaidBack(a.id, r.id))}
                    >
                      {`It pays back ${r.label}`}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={plain}
                    disabled={pending}
                    onClick={() => save(`${a.amount} saved as a gift`, () => saveGift(a.id))}
                  >
                    It was a gift
                  </button>
                </form>
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-subtle mt-2">
            A loan is added to your debts and stops counting as income. A repayment lowers what they owe you. A gift counts
            as income. For anything else,{" "}
            <Link href="/unsorted" className="underline hover:text-ink">
              file it on Unsorted
            </Link>
            .
          </p>
        </section>
      )}
      <section className="mb-8">
        <h2 className="display text-xl mb-3">You owe</h2>
        {loans(owe, "Record payment", "No personal loans saved.")}
        {owe.length > 0 && (
          <p className="text-xs text-ink-subtle mt-2">
            After you pay someone back,{" "}
            <Link href="/balances" className="underline hover:text-ink">
              update your cash balance
            </Link>{" "}
            too, or{" "}
            <Link href="/cash-ahead" className="underline hover:text-ink">
              Cash ahead
            </Link>{" "}
            will count that money as still yours.
          </p>
        )}
      </section>
      <section className="mb-8">
        <h2 className="display text-xl mb-3">Owed to you</h2>
        {loans(owed, "They paid this", "Nothing saved. To add one, create an asset on the dashboard with type Other and a name such as “Sam's debt”.")}
      </section>
    </div>
  );
}
