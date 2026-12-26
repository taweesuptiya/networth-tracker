"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { restartProjection, undoRestart, type Restarted } from "@/app/actions/plan-restart";

export function PlanRestartButton({ pay, invest, seen }: { pay: number; invest: number; seen: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<Restarted | null>(null);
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

  return (
    <div className="mb-8" aria-live="polite">
      {done ? (
        <div className="card-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>Saved. Your projection and budget now start from today.</span>
          <button
            className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const res = await undoRestart(done);
                if (!res.error) setDone(null);
                return res.error;
              })
            }
          >
            Undo
          </button>
        </div>
      ) : (
        <button
          className="px-4 py-2 rounded-lg text-sm bg-ink text-paper disabled:opacity-50"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const res = await restartProjection({ pay, invest, seen });
              if (res.done) setDone(res.done);
              return res.error;
            })
          }
        >
          {pending ? "Saving" : "Use this plan"}
        </button>
      )}
      {error && (
        <p role="alert" className="text-sm text-oxblood-bright mt-3">
          {error}
        </p>
      )}
    </div>
  );
}
