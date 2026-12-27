"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createRule,
  deleteCategoryAlias,
  deleteRule,
  saveCategoryAlias,
  seedDefaultRules,
} from "@/app/actions/accounts";
import type { Rule } from "@/lib/tx-rules";
import { FirstRows } from "@/components/first-rows";

const TX_TYPES: Rule["set_tx_type"][] = [
  "income",
  "expense",
  "transfer",
  "transfer_in",
  "cc_payment",
  "cc_payment_received",
  "reimbursement",
  "asset_buy",
  "asset_sell",
  "auto",
];

const TYPE_LABEL: Record<string, string> = {
  income: "Income",
  expense: "Spending",
  transfer: "Moved out (own account)",
  transfer_in: "Moved in (own account)",
  cc_payment: "Card bill paid (bank side)",
  cc_payment_received: "Card bill paid (card side)",
  reimbursement: "Refund / reimbursement",
  asset_buy: "Investment buy",
  asset_sell: "Investment sell",
  auto: "Unsorted (needs a look)",
};

export type AliasRow = { id: string; alias: string; category: string };

export function RulesManager({
  workspaceId,
  rules,
  workspaces = [],
  aliases = [],
}: {
  workspaceId: string;
  rules: Rule[];
  workspaces?: { id: string; name: string }[];
  aliases?: AliasRow[];
}) {
  const [showForm, setShowForm] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const router = useRouter();
  const [pattern, setPattern] = useState("");
  const [matchType, setMatchType] = useState<"contains" | "regex">("contains");
  const [accountType, setAccountType] = useState<Rule["applies_to_account_type"]>("all");
  const [direction, setDirection] = useState<Rule["applies_to_direction"]>("all");
  const [setTxType, setSetTxType] = useState<Rule["set_tx_type"]>("expense");
  const [setCategory, setSetCategory] = useState("");
  const [priority, setPriority] = useState(100);
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [targetWs, setTargetWs] = useState("");
  const [splitPrincipal, setSplitPrincipal] = useState(false);
  const [flagReview, setFlagReview] = useState(false);
  const [aliasFrom, setAliasFrom] = useState("");
  const [aliasTo, setAliasTo] = useState("");
  const otherWorkspaces = workspaces.filter((w) => w.id !== workspaceId);
  const wsName = (id: string | null | undefined) => workspaces.find((w) => w.id === id)?.name ?? "";

  function onAddAlias(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveCategoryAlias(workspaceId, aliasFrom, aliasTo);
      if (res.error) setError(res.error);
      else {
        setAliasFrom("");
        setAliasTo("");
        router.refresh();
      }
    });
  }

  function onDeleteAlias(id: string) {
    setError(null);
    startTransition(async () => {
      const res = await deleteCategoryAlias(id);
      if (res.error) setError(res.error);
      router.refresh();
    });
  }

  function onAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createRule({
        workspace_id: workspaceId,
        priority,
        pattern,
        match_type: matchType,
        applies_to_account_type: accountType,
        applies_to_direction: direction,
        set_tx_type: setTxType,
        set_category: setCategory.trim() || null,
        min_amount: minAmount.trim() ? Number(minAmount) : null,
        max_amount: maxAmount.trim() ? Number(maxAmount) : null,
        target_workspace_id: targetWs || null,
        split_principal: splitPrincipal,
        flag_review: flagReview,
      });
      if (res.error) setError(res.error);
      else {
        setPattern("");
        setSetCategory("");
        setMinAmount("");
        setMaxAmount("");
        setTargetWs("");
        setSplitPrincipal(false);
        setFlagReview(false);
        router.refresh();
      }
    });
  }

  function onDelete(id: string) {
    if (!confirm("Delete this rule?")) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteRule(id);
      if (res.error) setError(res.error);
      router.refresh();
    });
  }

  function onSeed() {
    if (!confirm("Add the starter rule pack? (You can edit/delete any of them after.)")) return;
    startTransition(async () => {
      await seedDefaultRules(workspaceId);
      router.refresh();
    });
  }

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-6 mb-6">
      <div className="flex justify-between items-center mb-3">
        <h2 className="text-sm font-medium text-zinc-500">
          Categorization rules ({rules.length})
        </h2>
        <div className="flex gap-2 text-xs">
          {rules.length === 0 && (
            <button
              onClick={onSeed}
              disabled={pending}
              className="text-blue-600 hover:text-blue-700"
            >
              ✨ Seed default rules
            </button>
          )}
          <button
            onClick={() => setShowForm((v) => !v)}
            className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            {showForm ? "Cancel" : "+ Add rule"}
          </button>
        </div>
      </div>

      {rules.length > 0 && (
        <div className="mb-3">
        <FirstRows kind="table" total={rules.length}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-zinc-500">
              <tr>
                <th className="px-2 py-1">Prio</th>
                <th className="px-2 py-1">Pattern</th>
                <th className="px-2 py-1">Match</th>
                <th className="px-2 py-1">Account</th>
                <th className="px-2 py-1">Dir</th>
                <th className="px-2 py-1">Amount</th>
                <th className="px-2 py-1">→ Type</th>
                <th className="px-2 py-1">→ Category</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} className="border-t border-zinc-200 dark:border-zinc-800">
                  <td className="px-2 py-1">{r.priority}</td>
                  <td className="px-2 py-1 font-mono break-all max-w-64">{r.pattern}</td>
                  <td className="px-2 py-1 text-zinc-500">{r.match_type}</td>
                  <td className="px-2 py-1 text-zinc-500">{r.applies_to_account_type}</td>
                  <td className="px-2 py-1 text-zinc-500">{r.applies_to_direction}</td>
                  <td className="px-2 py-1 text-zinc-500">
                    {r.min_amount != null || r.max_amount != null
                      ? `${r.min_amount ?? ""}–${r.max_amount ?? ""}`
                      : "any"}
                  </td>
                  <td className="px-2 py-1">
                    {TYPE_LABEL[r.set_tx_type] ?? r.set_tx_type}
                    {r.target_workspace_id ? ` → ${wsName(r.target_workspace_id)}` : ""}
                    {r.split_principal ? " · interest only" : ""}
                    {r.flag_review ? " · needs a look" : ""}
                  </td>
                  <td className="px-2 py-1">{r.set_category ?? "—"}</td>
                  <td className="px-2 py-1 text-right">
                    <button
                      onClick={() => onDelete(r.id)}
                      disabled={pending}
                      className="text-red-500 hover:text-red-600"
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </FirstRows>
        </div>
      )}

      {showForm && (
        <form onSubmit={onAdd} className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs pt-2">
          <input
            type="number"
            value={priority}
            onChange={(e) => setPriority(Number(e.target.value))}
            placeholder="Priority (lower = first)"
            className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          />
          <input
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="Pattern (e.g. AGODA)"
            required
            className="col-span-2 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 font-mono"
          />
          <select
            aria-label="How to match"
            value={matchType}
            onChange={(e) => setMatchType(e.target.value as typeof matchType)}
            className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          >
            <option value="contains">Contains</option>
            <option value="regex">Regex</option>
          </select>
          <select
            aria-label="Account type"
            value={accountType}
            onChange={(e) =>
              setAccountType(e.target.value as Rule["applies_to_account_type"])
            }
            className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          >
            <option value="all">All accounts</option>
            <option value="savings">Savings only</option>
            <option value="credit_card">Credit card only</option>
            <option value="cash">Cash only</option>
          </select>
          <select
            aria-label="Money in or out"
            value={direction}
            onChange={(e) => setDirection(e.target.value as Rule["applies_to_direction"])}
            className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          >
            <option value="all">Any direction</option>
            <option value="credit">Credit only</option>
            <option value="debit">Debit only</option>
          </select>
          <select
            aria-label="Type to set"
            value={setTxType}
            onChange={(e) => setSetTxType(e.target.value as Rule["set_tx_type"])}
            className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          >
            {TX_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t] ?? t}
              </option>
            ))}
          </select>
          <input
            value={setCategory}
            onChange={(e) => setSetCategory(e.target.value)}
            placeholder="Category (e.g. Dining)"
            className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          />
          <input
            type="number"
            value={minAmount}
            onChange={(e) => setMinAmount(e.target.value)}
            placeholder="Min amount (optional)"
            className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          />
          <input
            type="number"
            value={maxAmount}
            onChange={(e) => setMaxAmount(e.target.value)}
            placeholder="Max amount (optional)"
            className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          />
          {otherWorkspaces.length > 0 && (
            <select
              value={targetWs}
              onChange={(e) => {
                setTargetWs(e.target.value);
                // Usually a transfer; pick Expense after this to count it as spending here.
                if (e.target.value) setSetTxType("transfer");
              }}
              className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
            >
              <option value="">Not money moved to another workspace</option>
              {otherWorkspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  Money moved to {w.name}
                </option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={splitPrincipal} onChange={(e) => setSplitPrincipal(e.target.checked)} />
            Loan payment: count interest only
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={flagReview} onChange={(e) => setFlagReview(e.target.checked)} />
            Always put on Needs a look
          </label>
          <button
            type="submit"
            disabled={pending || !pattern.trim()}
            className="col-span-2 md:col-span-1 px-3 py-1.5 rounded bg-zinc-900 dark:bg-zinc-100 text-zinc-100 dark:text-zinc-900 disabled:opacity-50"
          >
            Add rule
          </button>
        </form>
      )}
      <div className="mt-6 border-t border-zinc-200 dark:border-zinc-800 pt-4">
        <h3 className="text-sm font-medium text-zinc-500 mb-1">Category names ({aliases.length})</h3>
        <p className="text-xs text-zinc-500 mb-2">
          Other spellings that should count under your budget&apos;s name, for example
          &quot;Grab Transport&quot; → &quot;Grab Food + Transport&quot;. Every import uses these.
        </p>
        {aliases.length > 0 && (
          <table className="w-full text-xs mb-2">
            <tbody>
              {aliases.map((a) => (
                <tr key={a.id} className="border-t border-zinc-200 dark:border-zinc-800">
                  <td className="px-2 py-1">{a.alias}</td>
                  <td className="px-2 py-1 text-zinc-500">→</td>
                  <td className="px-2 py-1">{a.category}</td>
                  <td className="px-2 py-1 text-right">
                    <button onClick={() => onDeleteAlias(a.id)} disabled={pending} className="text-red-500 hover:text-red-600">
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <form onSubmit={onAddAlias} className="flex gap-2 text-xs">
          <input
            aria-label="Other spelling"
            value={aliasFrom}
            onChange={(e) => setAliasFrom(e.target.value)}
            placeholder="Other spelling"
            className="flex-1 min-w-0 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          />
          <input
            aria-label="Budget name"
            value={aliasTo}
            onChange={(e) => setAliasTo(e.target.value)}
            placeholder="Budget name"
            className="flex-1 min-w-0 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1"
          />
          <button
            type="submit"
            disabled={pending || !aliasFrom.trim() || !aliasTo.trim()}
            className="px-3 py-1 rounded bg-zinc-900 dark:bg-zinc-100 text-zinc-100 dark:text-zinc-900 disabled:opacity-50"
          >
            Add
          </button>
        </form>
      </div>
      {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
    </div>
  );
}
