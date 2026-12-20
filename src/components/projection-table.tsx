"use client";

import { useState } from "react";
import Link from "next/link";
import type { MonthRow } from "@/lib/projection";

const fmt = (n: number) =>
  Math.round(n).toLocaleString("en-US", { maximumFractionDigits: 0 });

type ActualMonth = {
  // income - expense - money moved to your other accounts
  net?: number;
  month: string;
  income: number; // earned_income + moved_in
  earned_income: number;
  moved_in: number;
  expense: number;
  expense_by_category?: Record<string, number>;
  gross_expense_by_category?: Record<string, number>;
  reimbursement_by_category?: Record<string, number>;
};
export type SavedBudget = {
  month: string; // YYYY-MM
  income_budget: number;
  expense_budget: number;
  net_save_budget: number;
  total_networth_budget: number;
  expense_lines?: { label: string; amount: number }[];
};

function monthRange(month: string): { from: string; to: string } {
  // month = "YYYY-MM"
  const [y, m] = month.split("-").map(Number);
  const from = `${y}-${String(m).padStart(2, "0")}-01`;
  // last day of month
  const lastDay = new Date(y, m, 0).getDate();
  const to = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { from, to };
}

function txLink(workspaceId: string, month: string, opts: { category?: string; tx_type?: string }) {
  const { from, to } = monthRange(month);
  const params = new URLSearchParams({ ws: workspaceId, from, to });
  if (opts.category) params.set("category", opts.category);
  if (opts.tx_type) params.set("tx_type", opts.tx_type);
  return `/transactions?${params.toString()}`;
}

export function ProjectionTable({
  rows,
  actuals,
  savedBudgets,
  workspaceId,
  actualSavingByMonth,
  assetMonthValues,
}: {
  rows: MonthRow[];
  actuals: ActualMonth[];
  savedBudgets: SavedBudget[];
  workspaceId: string;
  actualSavingByMonth: Record<string, number>;
  assetMonthValues: Record<string, { type: string; values: Record<string, number> }>;
}) {
  const [showAll, setShowAll] = useState(false);
  const [expandExpenses, setExpandExpenses] = useState(false);
  const [expandAssets, setExpandAssets] = useState(false);
  const visible = showAll ? rows : rows.slice(0, 12);

  const actualMap = new Map(actuals.map((a) => [a.month, a]));
  const budgetMap = new Map(savedBudgets.map((b) => [b.month, b]));

  // Collect all expense category labels we know about (forecast + budget + actual)
  const allCategories = new Set<string>();
  for (const r of visible) for (const e of r.expense_breakdown) allCategories.add(e.label);
  for (const b of savedBudgets) for (const l of b.expense_lines ?? []) allCategories.add(l.label);
  for (const a of actuals)
    if (a.expense_by_category) for (const k of Object.keys(a.expense_by_category)) allCategories.add(k);
  const categories = Array.from(allCategories).sort();

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden mb-6">
      <div className="flex justify-between items-center px-4 py-3 border-b border-zinc-200 dark:border-zinc-800">
        <h2 className="text-sm font-medium text-zinc-500">
          Forecast vs Budget vs Actual
        </h2>
        <button
          onClick={() => setShowAll((v) => !v)}
          className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          {showAll ? `Show first 12` : `Show all ${rows.length}`}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-zinc-50 dark:bg-zinc-900 text-left text-zinc-500">
            <tr>
              <th className="px-3 py-2 sticky left-0 bg-zinc-50 dark:bg-zinc-900 z-10">
                Line
              </th>
              {visible.map((r) => (
                <th key={r.month} className="px-3 py-2 text-right whitespace-nowrap">
                  {r.month}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <Section label="INCOME" />
            <Row label="Forecast" values={visible.map((r) => r.total_income)} bold />
            <Row
              label="↳ Budget"
              values={visible.map((r) => budgetMap.get(r.month)?.income_budget ?? 0)}
              muted
            />
            <Row
              label="↳ Actual income"
              values={visible.map((r) => actualMap.get(r.month)?.earned_income ?? 0)}
              muted
              linkBuilder={(_v, i) => txLink(workspaceId, visible[i].month, { tx_type: "income" })}
            />
            <Row
              label="↳ Actual money moved in"
              values={visible.map((r) => actualMap.get(r.month)?.moved_in ?? 0)}
              muted
              linkBuilder={(_v, i) =>
                txLink(workspaceId, visible[i].month, { tx_type: "transfer_in" })
              }
            />
            <Row
              label="↳ Variance (Income + moved in − Budget)"
              values={visible.map((r) => {
                const b = budgetMap.get(r.month)?.income_budget ?? 0;
                const a = actualMap.get(r.month)?.income ?? 0;
                return b === 0 || a === 0 ? 0 : a - b;
              })}
              muted
              variance
              positiveIsGood
            />

            <SectionToggle
              label="EXPENSES"
              expanded={expandExpenses}
              onToggle={() => setExpandExpenses((v) => !v)}
            />
            <Row label="Forecast" values={visible.map((r) => r.expenses)} bold />
            <Row
              label="↳ Budget"
              values={visible.map((r) => budgetMap.get(r.month)?.expense_budget ?? 0)}
              muted
            />
            <Row
              label="↳ Actual (gross spend)"
              values={visible.map((r) => {
                const a = actualMap.get(r.month);
                if (!a) return 0;
                const gross = Object.values(a.gross_expense_by_category ?? {}).reduce((s, v) => s + v, 0);
                return gross > 0 ? gross : Math.max(0, a.expense);
              })}
              muted
              linkBuilder={(_v, i) => txLink(workspaceId, visible[i].month, { tx_type: "expense" })}
            />
            <Row
              label="↳ Reimbursements received"
              values={visible.map((r) => {
                const a = actualMap.get(r.month);
                if (!a?.reimbursement_by_category) return 0;
                return Object.values(a.reimbursement_by_category).reduce((s, v) => s + v, 0);
              })}
              muted
              positiveIsGood
              linkBuilder={(_v, i) => txLink(workspaceId, visible[i].month, { tx_type: "reimbursement" })}
            />
            <Row
              label="↳ Net actual (gross − reimb)"
              values={visible.map((r) => {
                const a = actualMap.get(r.month);
                if (!a) return 0;
                return Math.max(0, a.expense);
              })}
              muted
            />
            <Row
              label="↳ Variance (Net actual − Budget)"
              values={visible.map((r) => {
                const b = budgetMap.get(r.month)?.expense_budget ?? 0;
                const a = actualMap.get(r.month)?.expense ?? 0;
                return b === 0 || a === 0 ? 0 : a - b;
              })}
              muted
              variance
            />

            {expandExpenses &&
              categories.map((cat) => {
                const forecastVals = visible.map(
                  (r) => r.expense_breakdown.find((e) => e.label === cat)?.amount ?? 0
                );
                const budgetVals = visible.map(
                  (r) =>
                    budgetMap.get(r.month)?.expense_lines?.find((l) => l.label === cat)?.amount ??
                    0
                );
                const grossVals = visible.map(
                  (r) =>
                    actualMap.get(r.month)?.gross_expense_by_category?.[cat] ??
                    actualMap.get(r.month)?.expense_by_category?.[cat] ??
                    0
                );
                const reimbVals = visible.map(
                  (r) => actualMap.get(r.month)?.reimbursement_by_category?.[cat] ?? 0
                );
                const netVals = visible.map(
                  (r) => actualMap.get(r.month)?.expense_by_category?.[cat] ?? 0
                );
                const varianceVals = forecastVals.map((_, i) => {
                  const b = budgetVals[i];
                  const a = netVals[i];
                  return b === 0 || a === 0 ? 0 : a - b;
                });
                return (
                  <CategoryGroup
                    key={cat}
                    label={cat}
                    forecast={forecastVals}
                    budget={budgetVals}
                    gross={grossVals}
                    reimbursement={reimbVals}
                    actual={netVals}
                    variance={varianceVals}
                    linkBuilder={(_v, i) => txLink(workspaceId, visible[i].month, { category: cat })}
                    reimbLinkBuilder={(_v, i) =>
                      txLink(workspaceId, visible[i].month, { category: cat, tx_type: "reimbursement" })
                    }
                  />
                );
              })}

            <Section label="DEDUCTIONS" />
            <Row label="SSO" values={visible.map((r) => r.sso)} />
            <Row label="Provident" values={visible.map((r) => r.provident)} />
            <Row label="Employer match" values={visible.map((r) => r.employer)} />
            <Row label="Tax" values={visible.map((r) => r.tax)} />
            <Row label="Net pay" values={visible.map((r) => r.net_pay)} bold />

            <Section label="SAVINGS" />
            <Row label="Net cash save (forecast)" values={visible.map((r) => r.net_cash_save)} bold />
            <Row
              label="↳ Budget"
              values={visible.map((r) => budgetMap.get(r.month)?.net_save_budget ?? 0)}
              muted
            />
            <Row
              label="↳ Actual (Income − Expense)"
              values={visible.map((r) => {
                const a = actualMap.get(r.month);
                return a ? (a.net ?? a.income - a.expense) : 0;
              })}
              muted
            />
            <Row label="Net stock save" values={visible.map((r) => r.net_stock_save)} />
            <Row
              label="Saving rate %"
              values={visible.map((r) => r.saving_rate * 100)}
              percent
            />

            <SectionToggle
              label="ASSET BALANCES"
              expanded={expandAssets}
              onToggle={() => setExpandAssets((v) => !v)}
            />
            <Row label="Saving (forecast)" values={visible.map((r) => r.saving_balance)} />
            <Row
              label="↳ Saving (actual, from income−expense)"
              values={visible.map((r) => actualSavingByMonth[r.month] ?? 0)}
              muted
            />
            <Row label="Stock" values={visible.map((r) => r.stock_balance)} />
            <Row label="PVD" values={visible.map((r) => r.pvd_balance)} />
            <Row label="SSF+RMF" values={visible.map((r) => r.ssf_rmf_balance)} />
            <Row
              label="TOTAL NETWORTH (forecast)"
              values={visible.map((r) => r.total_networth)}
              bold
              highlight
            />
            <Row
              label="↳ Total (actual, replaces saving with actual)"
              values={visible.map((r) => {
                const actualSaving = actualSavingByMonth[r.month];
                if (actualSaving == null) return 0;
                // Replace the forecast saving balance with the actual one
                return r.total_networth - r.saving_balance + actualSaving;
              })}
              muted
            />
            <Row
              label="↳ Budget snapshot"
              values={visible.map(
                (r) => budgetMap.get(r.month)?.total_networth_budget ?? 0
              )}
              muted
            />

            {expandAssets && Object.keys(assetMonthValues).length > 0 && (
              <>
                <tr className="bg-paper-darker">
                  <td
                    colSpan={1000}
                    className="px-3 py-1 text-[10px] uppercase tracking-wide text-ink-faint sticky left-0 pl-6"
                  >
                    Per-asset monthly value (actual, from backfilled snapshots)
                  </td>
                </tr>
                {Object.entries(assetMonthValues)
                  .sort((a, b) => {
                    // Sort by type then name
                    if (a[1].type !== b[1].type) return a[1].type.localeCompare(b[1].type);
                    return a[0].localeCompare(b[0]);
                  })
                  .map(([name, info]) => {
                    const monthVals = visible.map((r) => info.values[r.month] ?? 0);
                    // Compute month-over-month change as supplementary line for clarity
                    const changeVals = monthVals.map((v, i) => {
                      if (i === 0) return 0;
                      const prev = monthVals[i - 1];
                      if (prev === 0 || v === 0) return 0;
                      return v - prev;
                    });
                    const hasAnyValue = monthVals.some((v) => v > 0);
                    if (!hasAnyValue) return null;
                    return (
                      <PerAssetGroup
                        key={name}
                        name={name}
                        type={info.type}
                        values={monthVals}
                        change={changeVals}
                      />
                    );
                  })}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Section({ label }: { label: string }) {
  return (
    <tr className="bg-zinc-100 dark:bg-zinc-800/50">
      <td
        colSpan={1000}
        className="px-3 py-1.5 text-[10px] uppercase tracking-wide font-medium text-zinc-500 sticky left-0"
      >
        {label}
      </td>
    </tr>
  );
}

function SectionToggle({
  label,
  expanded,
  onToggle,
}: {
  label: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <tr className="bg-zinc-100 dark:bg-zinc-800/50">
      <td
        colSpan={1000}
        className="px-3 py-1.5 text-[10px] uppercase tracking-wide font-medium text-zinc-500 sticky left-0 cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100"
        onClick={onToggle}
      >
        {expanded ? "▾" : "▸"} {label} {expanded ? "(per category)" : "— click to expand"}
      </td>
    </tr>
  );
}

function PerAssetGroup({
  name,
  type,
  values,
  change,
}: {
  name: string;
  type: string;
  values: number[];
  change: number[];
}) {
  return (
    <>
      <tr className="border-t border-zinc-200 dark:border-zinc-800">
        <td className="px-3 py-1.5 sticky left-0 bg-paper whitespace-nowrap pl-8">
          <span className="text-[10px] uppercase tracking-wide text-ink-faint mr-2 font-mono">
            {type.slice(0, 5)}
          </span>
          {name}
        </td>
        {values.map((v, i) => (
          <td key={i} className="px-3 py-1.5 text-right whitespace-nowrap font-mono">
            {v === 0 ? "—" : fmt(v)}
          </td>
        ))}
      </tr>
      <Row label="↳ M/M change" values={change} muted variance positiveIsGood />
    </>
  );
}

function CategoryGroup({
  label,
  forecast,
  budget,
  gross,
  reimbursement,
  actual,
  variance,
  linkBuilder,
  reimbLinkBuilder,
}: {
  label: string;
  forecast: number[];
  budget: number[];
  gross: number[];
  reimbursement: number[];
  actual: number[]; // net = gross - reimbursement
  variance: number[];
  linkBuilder: (value: number, index: number) => string;
  reimbLinkBuilder: (value: number, index: number) => string;
}) {
  const pctOfBudget = actual.map((a, i) => (budget[i] > 0 ? (a / budget[i]) * 100 : 0));
  const hasReimb = reimbursement.some((v) => v > 0);
  return (
    <>
      <tr className="border-t border-zinc-200 dark:border-zinc-800">
        <td className="px-3 py-1.5 sticky left-0 bg-white dark:bg-zinc-950 whitespace-nowrap font-medium pl-6">
          {label}
        </td>
        {forecast.map((v, i) => (
          <td key={i} className="px-3 py-1.5 text-right whitespace-nowrap">
            {v === 0 ? "—" : fmt(v)}
          </td>
        ))}
      </tr>
      <Row label="↳ Budget" values={budget} muted />
      {hasReimb && (
        <>
          <Row label="↳ Gross spend" values={gross} muted linkBuilder={linkBuilder} />
          <Row
            label="↳ Reimbursements"
            values={reimbursement.map((v) => -v)}
            muted
            linkBuilder={reimbLinkBuilder}
          />
        </>
      )}
      <Row label="↳ Net actual" values={actual} muted linkBuilder={linkBuilder} />
      <Row label="↳ % of budget" values={pctOfBudget} muted percent />
      <Row label="↳ Variance" values={variance} muted variance />
    </>
  );
}

function Row({
  label,
  values,
  bold,
  muted,
  highlight,
  percent,
  variance,
  positiveIsGood,
  linkBuilder,
}: {
  label: string;
  values: number[];
  bold?: boolean;
  muted?: boolean;
  highlight?: boolean;
  percent?: boolean;
  variance?: boolean;
  positiveIsGood?: boolean;
  linkBuilder?: (value: number, index: number) => string;
}) {
  return (
    <tr
      className={
        "border-t border-zinc-200 dark:border-zinc-800 " +
        (highlight ? "bg-blue-50 dark:bg-blue-950/30 " : "") +
        (muted ? "text-zinc-500 " : "") +
        (bold ? "font-medium " : "")
      }
    >
      <td className="px-3 py-1.5 sticky left-0 bg-white dark:bg-zinc-950 whitespace-nowrap">
        {label}
      </td>
      {values.map((v, i) => {
        let cls = "px-3 py-1.5 text-right whitespace-nowrap ";
        if (variance) {
          if (v > 0) cls += positiveIsGood ? "text-green-600 " : "text-red-500 ";
          else if (v < 0) cls += positiveIsGood ? "text-red-500 " : "text-green-600 ";
        }
        const display = percent
          ? `${v.toFixed(1)}%`
          : v === 0
            ? "—"
            : (variance && v > 0 ? "+" : "") + fmt(v);
        const inner =
          linkBuilder && v !== 0 ? (
            <Link
              href={linkBuilder(v, i)}
              prefetch={false}
              className="hover:underline hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              {display}
            </Link>
          ) : (
            display
          );
        return (
          <td key={i} className={cls}>
            {inner}
          </td>
        );
      })}
    </tr>
  );
}
