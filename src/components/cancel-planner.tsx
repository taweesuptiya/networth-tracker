"use client";

import { useState } from "react";

export type Service = { service: string; perMonth: number; manage: string | null };
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

// Tick what you could live without to see the yearly saving. Nothing is saved.
export function CancelPlanner({ services, currency }: { services: Service[]; currency: string }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const month = services.filter((s) => ticked.includes(s.service)).reduce((sum, s) => sum + s.perMonth, 0);
  return (
    <div className="card-surface rounded-2xl p-4">
      <ul>
        {services.map((s) => (
          <li key={s.service} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t first:border-t-0 py-2.5 text-sm">
            <label className="flex items-center gap-3 min-w-0">
              <input
                type="checkbox"
                checked={ticked.includes(s.service)}
                onChange={(e) =>
                  setTicked((t) => (e.target.checked ? [...t, s.service] : t.filter((x) => x !== s.service)))
                }
              />
              <span className="break-words min-w-0">{s.service}</span>
            </label>
            <span className="flex items-center gap-4 text-xs text-ink-subtle">
              <span className="tabular">{`${full(s.perMonth * 12)} ${currency} a year`}</span>
              {s.manage && (
                <a href={s.manage} target="_blank" rel="noreferrer" className="underline hover:text-ink">
                  Manage
                </a>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t pt-3 text-sm" role="status">
        {ticked.length === 0
          ? "Tick what you could stop, to see what it saves."
          : `Stopping ${ticked.length === 1 ? "this" : `these ${ticked.length}`} saves about ${full(month)} ${currency} a month, ${full(month * 12)} a year. Use Manage to cancel; this page can't do it for you.`}
      </p>
    </div>
  );
}
