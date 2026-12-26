"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { joinCategory, undoJoin, type Joined } from "@/app/actions/category-join";
import { MAX_ROWS, type CategoryRow } from "@/lib/category-join";

const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const count = (n: number) => `${full(n)} ${n === 1 ? "row" : "rows"}`;

export function CategoryJoinList({
  workspaceId,
  rows,
  names,
  currency,
}: {
  workspaceId: string;
  rows: CategoryRow[];
  names: string[]; // categories to choose from
  currency: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<Joined[]>([]);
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
  const join = (r: CategoryRow, into: string) =>
    run(async () => {
      const res = await joinCategory({ workspaceId, from: r.name, into, shown: r.rows });
      if (res.joined) setDone((d) => [res.joined!, ...d]);
      return res.error;
    });

  const about = (r: CategoryRow) => (
    <div className="flex-1 basis-56 min-w-0">
      <p className="text-sm font-medium break-words">{r.name}</p>
      <p className="text-xs text-ink-subtle mt-1">{`${count(r.rows)}, ${full(r.spent)} ${currency} after money paid back`}</p>
    </div>
  );
  const clear = rows.filter((r) => r.into);
  // Names with no budget line are the ones worth checking by hand.
  const rest = rows.filter((r) => !r.into && !r.budgeted && r.rows <= MAX_ROWS);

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
              <span className="min-w-0 break-words">{`${count(d.ids.length)} moved from ${d.from} to ${d.into}`}</span>
              {/* A later move can build on this one, so undo the newest first. */}
              {i === 0 && (
                <button
                  className={plain}
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      const res = await undoJoin(d);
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
      <section className="mb-8">
        <h2 className="display text-xl mb-3">Saved under two names</h2>
        {clear.length === 0 ? (
          <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">No category is saved under two names.</p>
        ) : (
          <ul className="space-y-3">
            {clear.map((r) => (
              <li key={r.name} className="card-surface rounded-2xl p-4 flex flex-wrap items-center gap-3">
                {about(r)}
                <p className="text-xs flex-1 basis-56">
                  {r.why === "alias"
                    ? `You already chose to call this ${r.into}, but these rows still have the old name.`
                    : `This looks like ${r.into}, spelled another way.`}
                </p>
                <button className={primary} disabled={pending} onClick={() => join(r, r.into!)}>
                  {`Move to ${r.into}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {rest.length > 0 && (
        <section>
          <h2 className="display text-xl mb-1">No budget line</h2>
          <p className="text-sm text-ink-subtle mb-3">If one of these belongs in another category, choose it. Otherwise leave it.</p>
          <ul className="space-y-3">
            {rest.map((r) => (
              <li key={r.name} className="card-surface rounded-2xl p-4">
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    join(r, String(new FormData(e.currentTarget).get("into") ?? ""));
                  }}
                >
                  {about(r)}
                  <label className="text-xs text-ink-subtle">
                    Belongs in
                    <select
                      name="into"
                      required
                      defaultValue=""
                      aria-label={`Category for ${r.name}`}
                      className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-48"
                    >
                      <option value="">Choose</option>
                      {names
                        .filter((n) => n !== r.name)
                        .map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button className={plain} disabled={pending}>
                    Move
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
