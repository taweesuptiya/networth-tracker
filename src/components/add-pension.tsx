"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addPension, undoPension } from "@/app/actions/balances";

const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const show = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

// Asks for the provident fund the plan expects. Stays after saving, to offer Undo.
export function AddPension({ ask }: { ask: { workspaceId: string; owner: string; monthly: number } | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [added, setAdded] = useState<{ id: string; value: number } | null>(null);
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

  if (!ask && !added) return null;
  return (
    <section className="card-surface rounded-2xl p-4 mb-3" aria-label="Provident fund">
      {error && (
        <p role="alert" className="text-sm text-oxblood-bright mb-2">
          {error}
        </p>
      )}
      {added ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
          <span>{`Provident fund added: ${show(added.value)} THB`}</span>
          <button
            className={plain}
            disabled={pending}
            onClick={() =>
              run(async () => {
                const res = await undoPension(added.id, added.value);
                if (!res.error) setAdded(null);
                return res.error;
              })
            }
          >
            Undo
          </button>
        </div>
      ) : (
        ask && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const value = Number(new FormData(e.currentTarget).get("pension"));
              run(async () => {
                const res = await addPension(ask.workspaceId, value);
                if (res.id) setAdded({ id: res.id, value });
                return res.error;
              });
            }}
          >
            <h2 className="text-sm font-medium">Do you have a provident fund?</h2>
            <p className="text-xs text-ink-subtle mt-1">
              {`${ask.owner}'s plan puts ${show(ask.monthly)} THB a month into one, your part and your employer's. None is saved here, so your net worth leaves it out. The fund's app or yearly statement shows the balance. If you don't have one, `}
              <Link href="/plan-restart" className="underline hover:text-ink">
                restart the plan without it
              </Link>
              .
            </p>
            <div className="flex flex-wrap items-end gap-3 mt-3">
              <label className="text-xs text-ink-subtle">
                Its balance now (THB)
                <input
                  name="pension"
                  type="number"
                  min="0"
                  step="any"
                  required
                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-40"
                />
              </label>
              <button className="px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50" disabled={pending}>
                Add it
              </button>
            </div>
          </form>
        )
      )}
    </section>
  );
}
