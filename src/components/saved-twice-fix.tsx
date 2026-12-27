"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FirstRows } from "@/components/first-rows";
import { putBack, setCopiesAside, type SetAside } from "@/app/actions/set-aside";

export type TwicePair = {
  key: string;
  name: string;
  amount: string;
  value: number;
  sides: { id: string; workspaceId: string; workspace: string; text: string }[];
};

const primary = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50";
const plain = "px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50";
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

export function SavedTwiceFix({ pairs, currency }: { pairs: TwicePair[]; currency: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [keepAll, setKeepAll] = useState<{ id: string; name: string } | null>(null);
  const [done, setDone] = useState<{ label: string; rows: SetAside[] }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const workspaces = [...new Map(pairs.flatMap((p) => p.sides.map((s) => [s.workspaceId, s.workspace])))];
  const inKeepAll = pairs.filter((p) => p.sides.some((s) => s.workspaceId === keepAll?.id));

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
  const keep = (list: TwicePair[], workspaceId: string, label: string) =>
    run(async () => {
      const res = await setCopiesAside(
        list.map((p) => ({
          keep: p.sides.find((s) => s.workspaceId === workspaceId)!.id,
          aside: p.sides.find((s) => s.workspaceId !== workspaceId)!.id,
        }))
      );
      if (res.done.length > 0) setDone((d) => [{ label, rows: res.done }, ...d]);
      setKeepAll(null);
      return res.error;
    });

  return (
    <div>
      {error && (
        <p role="alert" className="card-surface rounded-2xl p-4 mb-4 text-sm text-oxblood-bright">
          {error}
        </p>
      )}
      {done.length > 0 && (
        <ul className="card-surface rounded-2xl p-4 mb-4 text-sm space-y-2" aria-live="polite">
          {done.map((d) => (
            <li key={d.rows[0].id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {`Set aside ${d.rows.length === 1 ? "1 copy" : `${d.rows.length} copies`}: ${d.label}`}
              </span>
              <button
                className={plain}
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const res = await putBack(d.rows);
                    setDone((all) =>
                      all.flatMap((x) => (x !== d ? [x] : res.left.length > 0 ? [{ ...d, rows: res.left }] : []))
                    );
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
      {pairs.length > 0 && (
        <div className="card-surface rounded-2xl p-4 mb-4 text-sm">
          {keepAll ? (
            <>
              <p className="mb-3">
                {`Keep ${inKeepAll.length === 1 ? "1 charge" : `${inKeepAll.length} charges`} in ${keepAll.name} and set the other ${inKeepAll.length === 1 ? "copy" : "copies"} aside? Household spending falls by ${full(inKeepAll.reduce((s, p) => s + p.value, 0))} ${currency}. Nothing is deleted.`}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className={primary}
                  disabled={pending}
                  onClick={() => keep(inKeepAll, keepAll.id, `kept in ${keepAll.name}`)}
                >
                  Set aside {inKeepAll.length === 1 ? "1 copy" : `${inKeepAll.length} copies`}
                </button>
                <button className={plain} disabled={pending} onClick={() => setKeepAll(null)}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mb-3">
                Keep each charge in the workspace that pays that card&apos;s bill. If all of these are from one card, fix
                them together:
              </p>
              <div className="flex flex-wrap gap-2">
                {workspaces.map(([id, name]) => (
                  <button key={id} className={plain} disabled={pending} onClick={() => setKeepAll({ id, name })}>
                    Keep all in {name}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {pairs.length === 0 && (
        <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">No charge looks saved twice.</p>
      )}
      <FirstRows kind="list" total={pairs.length} openAll={!!keepAll}>
      <ul className="space-y-3">
        {pairs.map((p) => (
          <li key={p.key} className="card-surface rounded-2xl p-4">
            <div className="flex items-start justify-between gap-4">
              <p className="text-sm font-medium break-words min-w-0">{p.name}</p>
              <p className="metric text-lg whitespace-nowrap">
                {p.amount} <span className="text-xs text-ink-subtle">{currency}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-3 mt-3">
              {p.sides.map((s) => (
                <div key={s.id} className="text-xs text-ink-subtle">
                  <p className="mb-1">{s.text}</p>
                  <button
                    className={`${plain} text-ink`}
                    disabled={pending}
                    onClick={() => keep([p], s.workspaceId, `${p.name}, kept in ${s.workspace}`)}
                  >
                    Keep in {s.workspace}
                  </button>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
      </FirstRows>
    </div>
  );
}
