"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createGoal, updateGoal, deleteGoal } from "@/app/actions/goals";

export type Goal = {
  id: string;
  name: string;
  description: string | null;
  target_amount: number;
  target_date: string | null;
  asset_id: string | null;
};

export type AssetSummary = { id: string; name: string; value: number };

const EMPTY_FORM = {
  name: "",
  description: "",
  target_amount: "",
  target_date: "",
  asset_id: "",
};

function fmt(n: number) {
  return Math.round(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

function monthsUntil(dateStr: string): number {
  const target = new Date(dateStr);
  const now = new Date();
  return (
    (target.getFullYear() - now.getFullYear()) * 12 +
    (target.getMonth() - now.getMonth())
  );
}

export function GoalTracker({
  workspaceId,
  goals,
  assets,
  currentNetworth,
  baseCurrency,
  avgMonthlySavings = 0,
  savedFor = {},
}: {
  workspaceId: string;
  goals: Goal[];
  assets: AssetSummary[];
  currentNetworth: number;
  baseCurrency: string;
  avgMonthlySavings?: number;
  /** Each goal's share of its account, when goals share one. */
  savedFor?: Record<string, number>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState(EMPTY_FORM);

  function openAdd() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setAdding(true);
    setError(null);
  }

  function openEdit(g: Goal) {
    setForm({
      name: g.name,
      description: g.description ?? "",
      target_amount: String(g.target_amount),
      target_date: g.target_date ?? "",
      asset_id: g.asset_id ?? "",
    });
    setEditingId(g.id);
    setAdding(false);
    setError(null);
  }

  function closeForm() {
    setAdding(false);
    setEditingId(null);
    setError(null);
  }

  function submit() {
    const amt = parseFloat(form.target_amount);
    if (!form.name.trim() || isNaN(amt) || amt <= 0) {
      setError("Name and a valid target amount are required.");
      return;
    }
    setError(null);
    const input = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      target_amount: amt,
      target_date: form.target_date || null,
      asset_id: form.asset_id || null,
    };
    startTransition(async () => {
      const result = editingId
        ? await updateGoal(editingId, input)
        : await createGoal(workspaceId, input);
      if (result.error) {
        setError(result.error);
        return;
      }
      closeForm();
      router.refresh();
    });
  }

  function onDelete(id: string, name: string) {
    if (!confirm(`Delete goal "${name}"?`)) return;
    startTransition(async () => {
      const result = await deleteGoal(id);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div>
      <div className="flex items-baseline justify-between mb-4">
        <h2 className="display italic text-xl leading-none">Goals</h2>
        <Link href="/goals" className="text-xs underline text-ink-subtle hover:text-ink ml-auto mr-3">
          Monthly plan
        </Link>
        <button
          onClick={openAdd}
          className="text-xs px-3 py-1.5 rounded-lg border border-paper-border hover:bg-paper-darker"
        >
          + New goal
        </button>
      </div>

      {/* Add / Edit form */}
      {(adding || editingId) && (
        <div className="card-surface rounded-2xl p-5 mb-5 border border-paper-border">
          <h3 className="text-sm font-semibold mb-4">
            {editingId ? "Edit goal" : "New goal"}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Goal name (e.g. Emergency fund)"
              className="border border-paper-border rounded-lg px-3 py-2 text-sm bg-transparent"
            />
            <input
              type="number"
              inputMode="decimal"
              value={form.target_amount}
              onChange={(e) => setForm({ ...form, target_amount: e.target.value })}
              placeholder={`Target (${baseCurrency})`}
              className="border border-paper-border rounded-lg px-3 py-2 text-sm bg-transparent font-mono"
            />
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Notes (optional)"
              className="border border-paper-border rounded-lg px-3 py-2 text-sm bg-transparent"
            />
            <input
              type="month"
              value={form.target_date ? form.target_date.slice(0, 7) : ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  target_date: e.target.value ? e.target.value + "-01" : "",
                })
              }
              className="border border-paper-border rounded-lg px-3 py-2 text-sm bg-transparent"
            />
          </div>
          {assets.length > 0 && (
            <div className="mb-3">
              <select
                value={form.asset_id}
                onChange={(e) => setForm({ ...form, asset_id: e.target.value })}
                className="border border-paper-border rounded-lg px-3 py-2 text-sm bg-transparent w-full"
              >
                <option value="">Track against net worth, after debts</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} (current: {fmt(a.value)} {baseCurrency})
                  </option>
                ))}
              </select>
            </div>
          )}
          {error && <p className="text-xs text-oxblood-bright mb-2">{error}</p>}
          <div className="flex gap-2">
            <button
              onClick={submit}
              disabled={pending}
              className="px-4 py-2 rounded-lg bg-oxblood text-white text-sm font-medium disabled:opacity-50"
            >
              {pending ? "Saving…" : editingId ? "Save" : "Create"}
            </button>
            <button
              onClick={closeForm}
              className="px-4 py-2 rounded-lg border border-paper-border text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Goals list */}
      {goals.length === 0 ? (
        <p className="text-sm text-ink-subtle italic">
          No goals yet. Set a financial target to track your progress.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {goals.map((g) => {
            const target = Number(g.target_amount);
            const linkedAsset = assets.find((a) => a.id === g.asset_id);
            const current = linkedAsset ? (savedFor[g.id] ?? linkedAsset.value) : currentNetworth;
            const pct = Math.min(100, target > 0 ? (current / target) * 100 : 0);
            const remaining = Math.max(0, target - current);
            const mo = g.target_date ? monthsUntil(g.target_date) : null;
            const monthlyNeeded = mo && mo > 0 ? remaining / mo : null;
            const reached = current >= target;

            // Projected reach date using avg monthly savings
            const projectedMonths =
              !reached && avgMonthlySavings > 0
                ? Math.ceil(remaining / avgMonthlySavings)
                : null;
            const projectedLabel =
              projectedMonths != null
                ? new Date(Date.now() + projectedMonths * 30.5 * 24 * 60 * 60 * 1000)
                    .toLocaleDateString("en-GB", { month: "short", year: "numeric" })
                : null;

            return (
              <div
                key={g.id}
                className="card-surface rounded-2xl p-5"
              >
                <div className="flex items-start justify-between mb-1">
                  <div>
                    <p className="text-sm font-medium">{g.name}</p>
                    {g.description && (
                      <p className="text-xs text-ink-subtle mt-0.5">{g.description}</p>
                    )}
                  </div>
                  <div className="flex gap-2 ml-3 shrink-0">
                    <button
                      onClick={() => openEdit(g)}
                      className="text-[10px] text-ink-subtle hover:text-ink uppercase tracking-wider"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => onDelete(g.id, g.name)}
                      disabled={pending}
                      className="text-[10px] text-oxblood hover:opacity-70 uppercase tracking-wider"
                    >
                      Del
                    </button>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-1.5 rounded-full bg-paper-darker mt-3 mb-2 overflow-hidden">
                  <div
                    className={
                      "h-full rounded-full transition-all " +
                      (reached ? "bg-jade-bright" : "bg-oxblood")
                    }
                    style={{ width: `${pct}%` }}
                  />
                </div>

                {/* Stats */}
                <div className="flex items-baseline justify-between text-xs font-mono mt-1">
                  <span
                    className={reached ? "text-jade-bright font-semibold" : "text-ink"}
                  >
                    {fmt(current)}{" "}
                    <span className="text-ink-faint">
                      / {fmt(target)} {baseCurrency}
                    </span>
                  </span>
                  <span className={reached ? "text-jade-bright" : "text-ink-subtle"}>
                    {pct.toFixed(0)}%
                  </span>
                </div>

                {/* Deadline + monthly needed */}
                {!reached && (
                  <div className="mt-2 text-xs text-ink-subtle">
                    {g.target_date && mo !== null && (
                      <span>
                        {mo > 0 ? `${mo} months left` : "Past deadline"}
                        {mo > 0 && monthlyNeeded && monthlyNeeded > 0 ? (
                          <span>
                            {" · save "}
                            <span className="font-mono text-oxblood-bright">
                              {fmt(monthlyNeeded)}/mo
                            </span>
                          </span>
                        ) : null}
                      </span>
                    )}
                    {linkedAsset && (
                      <span className="ml-2 text-ink-faint">· via {linkedAsset.name}</span>
                    )}
                  </div>
                )}
                {reached && (
                  <p className="mt-1 text-xs text-jade-bright font-medium">Goal reached!</p>
                )}
                {!reached && projectedLabel && (
                  <p className="mt-1 text-[10px] text-ink-faint font-mono">
                    At current rate: <span className="text-ink-subtle">{projectedLabel}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
