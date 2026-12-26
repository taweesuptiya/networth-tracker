"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveGoal, undoSaveGoal, type SavedGoal } from "@/app/actions/save-goal";

export type CashAccount = { id: string; label: string };

const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1";
const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

// A goal filled in from a plan. The amount follows the plan until it's edited.
export function SaveGoal({
  name: startName,
  amount: startAmount,
  month: startMonth,
  note,
  accounts,
  currency,
  goalsHref,
}: {
  name: string;
  amount: number;
  month: string;
  note: string;
  accounts: CashAccount[];
  currency: string;
  goalsHref: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(startName);
  const [typed, setTyped] = useState<string | null>(null);
  const [month, setMonth] = useState(startMonth);
  const [assetId, setAssetId] = useState(accounts[0]?.id ?? "");
  const [saved, setSaved] = useState<SavedGoal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const amount = typed ?? String(Math.round(startAmount));

  if (accounts.length === 0)
    return <p className="text-sm text-ink-subtle">Add a cash account on the dashboard first, so the goal has somewhere to save.</p>;

  const run = (work: () => Promise<void>) =>
    startTransition(async () => {
      setError(null);
      try {
        await work();
        router.refresh();
      } catch {
        setError("Couldn't save. Check your connection and try again.");
      }
    });

  return (
    <div>
      {error && (
        <p role="alert" className="text-sm text-oxblood-bright mb-3">
          {error}
        </p>
      )}
      {saved ? (
        <div className="flex flex-wrap items-center gap-3 text-sm" aria-live="polite">
          <span>
            Saved: {saved.name}, {full(saved.amount)} {currency}.{" "}
            <Link href={goalsHref} className="underline hover:text-ink">
              See your goals
            </Link>
          </span>
          <button
            className={plain}
            disabled={pending}
            onClick={() =>
              run(async () => {
                const res = await undoSaveGoal(saved);
                if (res.error) setError(res.error);
                else setSaved(null);
              })
            }
          >
            Undo
          </button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const res = await saveGoal({ name, amount: Number(amount), month, assetId, note });
              setError(res.error);
              if (res.saved) setSaved(res.saved);
            });
          }}
        >
          <label className="text-xs text-ink-subtle">
            Goal
            <input className={`${field} w-48`} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="text-xs text-ink-subtle">
            Amount ({currency})
            <input
              className={`${field} w-32`}
              type="number"
              required
              min={1}
              step={1}
              value={amount}
              onChange={(e) => setTyped(e.target.value)}
            />
          </label>
          <label className="text-xs text-ink-subtle">
            Needed by
            <input className={field} type="month" required value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
          <label className="text-xs text-ink-subtle">
            Saved in
            <select className={field} value={assetId} onChange={(e) => setAssetId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <button className={primary} disabled={pending}>
            Save as a goal
          </button>
        </form>
      )}
    </div>
  );
}
