"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FirstRows } from "@/components/first-rows";
import { addRules, removeRules, type NewRule } from "@/app/actions/rule-ideas";

export type IdeaRow = NewRule & { files: string; why: string; instead: string | null };

const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";

export function RuleIdeasList({ ideas }: { ideas: IdeaRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<{ label: string; ids: string[] }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [sure, setSure] = useState(false); // the whole list shows before all of it is added

  const safe = ideas.filter((i) => !i.instead);
  const against = ideas.filter((i) => i.instead);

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
  const add = (list: IdeaRow[]) =>
    run(async () => {
      const res = await addRules(
        list.map(({ key, workspaceId, pattern, direction, txType, category, priority }) => ({
          key,
          workspaceId,
          pattern,
          direction,
          txType,
          category,
          priority,
        }))
      );
      if (res.added.length > 0)
        setDone((d) => [
          {
            label: res.added.length === 1 ? `Rule added: ${list.find((i) => i.key === res.added[0].key)!.pattern}` : `${res.added.length} rules added`,
            ids: res.added.map((a) => a.id),
          },
          ...d,
        ]);
      return res.error;
    });

  const list = (rows: IdeaRow[]) => (
    <ul className="space-y-3">
      {rows.map((i) => (
        <li key={i.key} className="card-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <p className="text-sm font-medium break-words">{i.pattern}</p>
            <p className="text-sm mt-1">{i.files}</p>
            <p className="text-xs text-ink-subtle mt-1">{i.why}</p>
            {i.instead && <p className="text-xs text-ink-subtle mt-1">{i.instead}</p>}
          </div>
          <button className={primary} disabled={pending} onClick={() => add([i])}>
            Add rule
          </button>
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
        <ul className="card-surface rounded-2xl p-4 mb-3 text-sm space-y-2" aria-live="polite">
          {done.map((d) => (
            <li key={d.ids[0]} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words">{d.label}</span>
              <button
                className={plain}
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const res = await removeRules(d.ids);
                    const left = d.ids.filter((id) => !res.removed.includes(id));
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
      {ideas.length === 0 && (
        <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">
          Nothing to add. Your rules already cover the names you file the same way each time.
        </p>
      )}
      {safe.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <button
            className={plain}
            disabled={pending}
            onClick={() => {
              if (sure) add(safe);
              setSure(!sure);
            }}
          >
            {sure ? `Yes, add all ${safe.length} rules below` : `Add all ${safe.length} rules`}
          </button>
          {sure && (
            <button className="text-sm underline text-ink-subtle hover:text-ink" onClick={() => setSure(false)}>
              Cancel
            </button>
          )}
        </div>
      )}
      <FirstRows kind="list" total={safe.length} openAll={sure}>{list(safe)}</FirstRows>
      {against.length > 0 && (
        <section className="mt-8">
          <h2 className="display text-xl mb-1">These go against a rule you have</h2>
          <p className="text-sm text-ink-subtle mb-3">
            Add one only if the way you filed it is right. If your rule is right, file the saved rows again instead.
          </p>
          <FirstRows kind="list" total={against.length}>{list(against)}</FirstRows>
        </section>
      )}
    </div>
  );
}
