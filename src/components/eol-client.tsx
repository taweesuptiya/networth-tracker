"use client";

import { useState, useMemo, useTransition, useEffect, useRef } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from "recharts";
import {
  calculateEol,
  freeAge,
  startFromToday,
  sharePriceFx,
  DEFAULT_EOL_SETTINGS,
  type EolConfig,
  type EolRowInput,
  type EolCalcRow,
  type OwedNow,
} from "@/lib/eol-projection";
import { saveEolConfig } from "@/app/actions/eol";

function fmt(n: number) {
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  return Math.round(n).toLocaleString("en-US");
}

const SETTINGS_FIELDS: { key: keyof typeof DEFAULT_EOL_SETTINGS; label: string; step?: number }[] = [
  { key: "birthYear", label: "Birth year", step: 1 },
  { key: "startYear", label: "Start year", step: 1 },
  { key: "endAge", label: "End age", step: 1 },
  { key: "startNW", label: "Starting NW", step: 100000 },
  { key: "startLiabilities", label: "Liabilities", step: 100000 },
  { key: "annualLiabPayment", label: "Annual liab payment", step: 10000 },
  { key: "returnRate", label: "Investment return %", step: 0.5 },
  { key: "liabRate", label: "Liabilities rate %", step: 0.05 },
  { key: "defaultTaxRate", label: "Tax rate %", step: 1 },
  { key: "defaultMonthlyCoL", label: "Monthly CoL", step: 5000 },
  { key: "colGrowthRate", label: "CoL growth % / yr", step: 0.5 },
];

const ROW_COLS: { key: keyof EolRowInput; label: string; type?: "text" | "number"; step?: number; width?: string }[] = [
  { key: "event", label: "Event", type: "text", width: "120px" },
  { key: "company", label: "Company", type: "text", width: "100px" },
  { key: "monthlySalary", label: "Monthly salary", step: 5000, width: "110px" },
  { key: "salaryGrowthPct", label: "Salary +%", step: 1, width: "80px" },
  { key: "cashBonus", label: "Cash bonus", step: 10000, width: "100px" },
  { key: "sharesVested", label: "# Shares", step: 100, width: "90px" },
  { key: "sharePrice", label: "Share price", step: 1, width: "90px" },
  { key: "monthlyColOverride", label: "Monthly CoL", step: 5000, width: "100px" },
];

export function EolClient({
  workspaceId,
  initialConfig,
  currency,
  usdToThb,
  worthNow,
  owed,
}: {
  workspaceId: string;
  initialConfig: EolConfig;
  currency: string;
  usdToThb: number;
  worthNow: number;
  owed: OwedNow;
}) {
  const [settings, setSettings] = useState<EolConfig>({
    ...DEFAULT_EOL_SETTINGS,
    ...initialConfig,
  });
  const [rows, setRows] = useState<EolRowInput[]>(initialConfig.rows);
  const [before, setBefore] = useState<{ settings: EolConfig; rows: EolRowInput[] } | null>(null);
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [kept, setKept] = useState(false); // the plan from today reached the database
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedCell, setSelectedCell] = useState<{ rowIdx: number; colKey: keyof EolRowInput } | null>(null);
  const [dragSource, setDragSource] = useState<{ rowIdx: number; colKey: keyof EolRowInput } | null>(null);
  const [dragEndRow, setDragEndRow] = useState<number | null>(null);
  const dragEndRowRef = useRef<number | null>(null);

  useEffect(() => {
    if (!dragSource) return;
    const onUp = () => {
      const endRow = dragEndRowRef.current;
      if (endRow !== null && endRow !== dragSource.rowIdx) {
        const lo = Math.min(dragSource.rowIdx, endRow);
        const hi = Math.max(dragSource.rowIdx, endRow);
        setRows((prev) => {
          const next = [...prev];
          const srcVal = next[dragSource.rowIdx]?.[dragSource.colKey];
          for (let i = lo; i <= hi; i++) {
            if (i === dragSource.rowIdx) continue;
            next[i] = { ...next[i], [dragSource.colKey]: srcVal };
          }
          return next;
        });
        setSaved(false);
      }
      setDragSource(null);
      setDragEndRow(null);
      dragEndRowRef.current = null;
    };
    document.addEventListener("mouseup", onUp);
    return () => document.removeEventListener("mouseup", onUp);
  }, [dragSource]);

  const calc = useMemo<EolCalcRow[]>(() => {
    const endYear = settings.birthYear + settings.endAge;
    const trimmed = rows.filter((r) => r.year <= endYear);
    // Share prices are entered in sharePriceCurrency (e.g. USD); income is in the base currency.
    const fx = sharePriceFx(settings.sharePriceCurrency, currency, usdToThb);
    return calculateEol({ ...settings, rows: trimmed }, fx);
  }, [settings, rows, currency, usdToThb]);

  const peakNW = Math.max(...calc.map((r) => r.netWorth));
  const finalNW = calc[calc.length - 1]?.netWorth ?? 0;
  const fireAge = freeAge(calc, settings.defaultTaxRate);
  const thisYear = new Date().getFullYear();
  const planned = calc.find((r) => r.year === thisYear)?.netWorth ?? null;

  function onStartFromToday() {
    const next = startFromToday({ ...settings, rows }, thisYear, worthNow, owed);
    setBefore({ settings, rows });
    setKept(false);
    setSettings(next);
    setRows(next.rows);
    setSaved(false);
  }

  function save(config: EolConfig, done: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        const res = await saveEolConfig(workspaceId, config);
        if (res.error) setError(`Couldn't save the plan: ${res.error}`);
        else done();
      } catch {
        setError("Couldn't save the plan. Check your connection and try again.");
      }
    });
  }

  // Undoes it, in the saved plan too when it was saved.
  function onPutBack() {
    if (!before) return;
    const old = before;
    const restore = () => {
      setSettings(old.settings);
      setRows(old.rows);
      setBefore(null);
      setKept(false);
      setSaved(false);
    };
    if (!kept) return restore();
    save({ ...old.settings, rows: old.rows }, restore);
  }

  function updateRow(idx: number, key: keyof EolRowInput, val: string | number | undefined) {
    setRows((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [key]: val };
      return next;
    });
    setSaved(false);
  }

  function updateSetting(key: keyof EolConfig, val: number) {
    setSettings((prev) => {
      const next = { ...prev, [key]: val };
      // Rebuild rows if year range changes
      if (key === "startYear" || key === "endAge" || key === "birthYear") {
        const endYear = next.birthYear + next.endAge;
        const existing = new Map(rows.map((r) => [r.year, r]));
        const newRows: EolRowInput[] = [];
        for (let y = next.startYear; y <= endYear; y++) {
          newRows.push(
            existing.get(y) ?? {
              year: y,
              monthlySalary: 0,
              salaryGrowthPct: 0,
              cashBonus: 0,
              sharesVested: 0,
              sharePrice: 0,
            }
          );
        }
        setRows(newRows);
      }
      return next;
    });
    setSaved(false);
  }

  function applyGlobalSalary() {
    const base = settings.globalMonthlySalary;
    const uplift = settings.globalSalaryUpliftPct;
    setRows((prev) =>
      prev.map((row, i) => ({
        ...row,
        monthlySalary: Math.round(base * Math.pow(1 + uplift / 100, i)),
        salaryGrowthPct: uplift,
      }))
    );
    setSaved(false);
  }

  function handleCellPaste(
    e: React.ClipboardEvent<HTMLInputElement>,
    startRowIdx: number,
    colKey: keyof EolRowInput
  ) {
    const text = e.clipboardData.getData("text");
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
    if (lines.length <= 1 && !lines[0]?.includes("\t")) return; // single cell — let browser handle
    e.preventDefault();

    const colKeys = ROW_COLS.map((c) => c.key);
    const startColIdx = colKeys.indexOf(colKey);

    setRows((prev) => {
      const next = [...prev];
      lines.forEach((line, rowOffset) => {
        const rowIdx = startRowIdx + rowOffset;
        if (rowIdx >= next.length) return;
        const cells = line.split("\t");
        cells.forEach((cell, colOffset) => {
          const targetColIdx = startColIdx + colOffset;
          if (targetColIdx >= colKeys.length) return;
          const targetKey = colKeys[targetColIdx];
          const col = ROW_COLS.find((c) => c.key === targetKey);
          if (!col) return;
          const trimmed = cell.trim();
          let val: string | number | undefined;
          if (col.type === "text") {
            val = trimmed;
          } else if (targetKey === "monthlyColOverride") {
            val = trimmed === "" ? undefined : parseFloat(trimmed.replace(/,/g, "")) || 0;
          } else {
            val = parseFloat(trimmed.replace(/,/g, "")) || 0;
          }
          next[rowIdx] = { ...next[rowIdx], [targetKey]: val };
        });
      });
      return next;
    });
    setSaved(false);
  }

  function onSave() {
    save({ ...settings, rows }, () => {
      setSaved(true);
      setKept(true);
    });
  }

  const chartData = calc.map((r) => ({
    year: r.year,
    age: r.age,
    nw: Math.round(r.netWorth / 1_000_000 * 10) / 10,
    passive: Math.round(r.passivePct),
  }));

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="card-surface rounded-2xl p-4 text-sm text-oxblood-bright">
          {error}
        </p>
      )}
      {before ? (
        <div className="card-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="flex-1 basis-64">
            {saved
              ? "Saved. The plan now starts from what you own today, after debts."
              : `The plan now starts from what you own today, after debts.${owed.loan > 0 ? " It charges loan interest on top of living costs, so leave that interest out of your monthly costs." : ""} ${kept ? "Your latest changes aren't saved yet." : "Nothing is saved yet."}`}
          </span>
          {!saved && (
            <button
              onClick={onSave}
              disabled={pending}
              className="px-3 py-1.5 rounded-lg text-sm bg-ink text-paper disabled:opacity-50"
            >
              {pending ? "Saving…" : "Save this plan"}
            </button>
          )}
          <button
            onClick={onPutBack}
            disabled={pending}
            className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 disabled:opacity-50"
          >
            Put the old plan back
          </button>
        </div>
      ) : (
        planned != null && (
          <div className="card-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="flex-1 basis-64">
              {`This plan expects ${fmt(planned)} ${currency} by the end of ${thisYear}. You own ${fmt(worthNow - owed.total)} ${currency} in this workspace today${owed.total > 0 ? ", after debts" : ""}.`}
            </span>
            <button onClick={onStartFromToday} className="px-3 py-1.5 rounded-lg text-sm bg-ink text-paper">
              Start from today
            </button>
          </div>
        )
      )}
      {/* KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "Peak NW", value: fmt(peakNW) + " " + currency },
          { label: "Final NW (age " + settings.endAge + ")", value: fmt(finalNW) + " " + currency },
          { label: "Returns cover costs at age", value: fireAge ? String(fireAge) : "—" },
          { label: "Years until then", value: fireAge ? String(fireAge - (new Date().getFullYear() - settings.birthYear)) : "—" },
        ].map((k) => (
          <div key={k.label} className="card-surface rounded-2xl p-4">
            <div className="text-[11px] uppercase tracking-wider text-zinc-500 mb-1">{k.label}</div>
            <div className="text-xl font-semibold">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Chart */}
      <div className="card-surface rounded-2xl p-4">
        <div className="text-sm font-medium mb-3">Net worth trajectory (M {currency})</div>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={chartData} margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.06)" />
            <XAxis dataKey="year" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => v + "M"} />
            <Tooltip
              formatter={(val, name) =>
                name === "nw"
                  ? [Number(val).toFixed(1) + "M " + currency, "Net Worth"]
                  : [Number(val).toFixed(0) + "%", "Passive %"]
              }
              labelFormatter={(label) => {
                const row = calc.find((r) => r.year === Number(label));
                return `${label} (age ${row?.age ?? ""})`;
              }}
            />
            {fireAge !== null && (
              <ReferenceLine
                x={fireAge + settings.birthYear}
                stroke="#22c55e"
                strokeDasharray="4 4"
                label="Returns cover costs"
              />
            )}
            <Line type="monotone" dataKey="nw" stroke="#6366f1" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Settings toggle */}
      <div className="card-surface rounded-2xl">
        <button
          className="w-full flex items-center justify-between px-5 py-3 text-sm font-medium"
          onClick={() => setSettingsOpen((o) => !o)}
        >
          <span>Global settings</span>
          <span className="text-zinc-400 text-xs">{settingsOpen ? "▲ collapse" : "▼ expand"}</span>
        </button>
        {settingsOpen && (
          <div className="px-5 pb-5 border-t pt-4">
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {SETTINGS_FIELDS.map(({ key, label, step }) => (
                <label key={key} className="flex flex-col gap-1">
                  <span className="text-[11px] text-zinc-500">{label}</span>
                  <input
                    type="number"
                    step={step ?? 1}
                    value={(settings as unknown as Record<string, number>)[key]}
                    onChange={(e) => updateSetting(key, parseFloat(e.target.value) || 0)}
                    className="rounded border border-zinc-200 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm w-full"
                  />
                </label>
              ))}
              {/* Share price currency — text field */}
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Share price currency</span>
                <input
                  type="text"
                  value={settings.sharePriceCurrency}
                  onChange={(e) => setSettings((p) => ({ ...p, sharePriceCurrency: e.target.value.toUpperCase() }))}
                  maxLength={5}
                  placeholder="USD"
                  className="rounded border border-zinc-200 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm w-full font-mono"
                />
              </label>
            </div>

            {/* Salary auto-fill */}
            <div className="mt-5 pt-4 border-t">
              <div className="text-[11px] uppercase tracking-wider text-zinc-500 mb-3">Salary projection auto-fill</div>
              <div className="flex flex-wrap gap-3 items-end">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-zinc-500">Starting monthly salary</span>
                  <input
                    type="number"
                    step={5000}
                    value={settings.globalMonthlySalary}
                    onChange={(e) => updateSetting("globalMonthlySalary", parseFloat(e.target.value) || 0)}
                    className="rounded border border-zinc-200 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm w-40"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-zinc-500">Annual uplift %</span>
                  <input
                    type="number"
                    step={0.5}
                    value={settings.globalSalaryUpliftPct}
                    onChange={(e) => updateSetting("globalSalaryUpliftPct", parseFloat(e.target.value) || 0)}
                    className="rounded border border-zinc-200 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm w-28"
                  />
                </label>
                <button
                  onClick={applyGlobalSalary}
                  className="px-3 py-1.5 text-xs rounded border border-zinc-300 dark:border-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Apply to all rows
                </button>
              </div>
              <p className="text-[11px] text-zinc-400 mt-2">
                Overwrites monthly salary in every row with compound growth from the starting value.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 mt-4">
              {saved && <span className="text-xs text-green-600">Saved ✓</span>}
              <button
                onClick={onSave}
                disabled={pending}
                className="px-3 py-1.5 text-xs rounded bg-zinc-900 dark:bg-zinc-100 text-zinc-100 dark:text-zinc-900 disabled:opacity-50"
              >
                {pending ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Year table */}
      <div className="card-surface rounded-2xl p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="text-sm font-medium">Year-by-year inputs & projections</div>
          <div className="flex items-center gap-2">
            {saved && <span className="text-xs text-green-600">Saved ✓</span>}
            <button
              onClick={onSave}
              disabled={pending}
              className="px-3 py-1.5 text-xs rounded bg-zinc-900 dark:bg-zinc-100 text-zinc-100 dark:text-zinc-900 disabled:opacity-50"
            >
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="text-xs border-collapse min-w-full">
            <thead>
              <tr className="border-b">
                <th className="text-left py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap sticky left-0 bg-white dark:bg-zinc-900 z-10">Year</th>
                <th className="text-left py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">Age</th>
                {ROW_COLS.map((c) => (
                  <th key={c.key} className="text-left py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">
                    {c.key === "sharePrice" ? `Share price (${settings.sharePriceCurrency})` : c.label}
                  </th>
                ))}
                <th className="text-right py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">Active</th>
                <th className="text-right py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">Passive</th>
                <th className="text-right py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">% Passive</th>
                <th className="text-right py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">Total</th>
                <th className="text-right py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">Tax</th>
                <th className="text-right py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">After tax</th>
                <th className="text-right py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">CoL</th>
                <th className="text-right py-1.5 pr-3 font-medium text-zinc-500 whitespace-nowrap">Savings</th>
                <th className="text-right py-1.5 font-medium text-zinc-500 whitespace-nowrap">Net Worth</th>
              </tr>
            </thead>
            <tbody
              onMouseLeave={() => {
                if (dragSource) { dragEndRowRef.current = dragSource.rowIdx; setDragEndRow(dragSource.rowIdx); }
              }}
            >
              {calc.map((row, idx) => {
                const isFireYear = fireAge === row.age;
                const inDragRange = dragSource !== null && dragEndRow !== null &&
                  idx >= Math.min(dragSource.rowIdx, dragEndRow) &&
                  idx <= Math.max(dragSource.rowIdx, dragEndRow) &&
                  idx !== dragSource.rowIdx;
                return (
                  <tr
                    key={row.year}
                    onMouseEnter={() => {
                      if (dragSource) { dragEndRowRef.current = idx; setDragEndRow(idx); }
                    }}
                    className={
                      "border-b " +
                      (isFireYear
                        ? "bg-green-50 dark:bg-green-950/30"
                        : idx % 2 === 0
                        ? "bg-transparent"
                        : "bg-zinc-50/50 dark:bg-zinc-800/20")
                    }
                  >
                    <td className="py-1 pr-3 font-mono tabular-nums sticky left-0 bg-inherit z-10">{row.year}</td>
                    <td className="py-1 pr-3 font-mono tabular-nums text-zinc-500">{row.age}</td>

                    {/* Spreadsheet-style cells: display value, click to edit */}
                    {ROW_COLS.map((col) => {
                      const isSelected = selectedCell?.rowIdx === idx && selectedCell?.colKey === col.key;
                      const isDragSource = dragSource?.rowIdx === idx && dragSource?.colKey === col.key;
                      const isDragHighlight = dragSource?.colKey === col.key && inDragRange;
                      const rawVal = col.key === "monthlyColOverride"
                        ? rows[idx]?.monthlyColOverride
                        : rows[idx]?.[col.key];
                      const displayVal = rawVal == null || rawVal === ""
                        ? ""
                        : col.type !== "text"
                        ? Number(rawVal).toLocaleString("en-US")
                        : String(rawVal);
                      return (
                        <td
                          key={col.key}
                          className={
                            "relative p-0 " +
                            (isDragHighlight ? "bg-blue-100 dark:bg-blue-900/30" : "") +
                            (isDragSource ? " outline outline-2 outline-blue-500" : "")
                          }
                          style={{ minWidth: col.width, height: "28px" }}
                          onClick={() => { if (!isSelected) setSelectedCell({ rowIdx: idx, colKey: col.key }); }}
                        >
                          {isSelected ? (
                            <input
                              autoFocus
                              type={col.type === "text" ? "text" : "number"}
                              step={col.step ?? 1}
                              defaultValue={rawVal ?? ""}
                              placeholder={col.key === "monthlyColOverride" ? String(Math.round(settings.defaultMonthlyCoL)) : ""}
                              onChange={(e) => {
                                const v: string | number | undefined =
                                  col.type === "text"
                                    ? e.target.value
                                    : col.key === "monthlyColOverride"
                                    ? e.target.value === "" ? undefined : parseFloat(e.target.value) || 0
                                    : parseFloat(e.target.value) || 0;
                                updateRow(idx, col.key, v);
                              }}
                              onPaste={(e) => handleCellPaste(e, idx, col.key)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === "Escape") setSelectedCell(null);
                                if (e.key === "Tab") {
                                  e.preventDefault();
                                  const colIdx = ROW_COLS.findIndex((c) => c.key === col.key);
                                  const nextCol = ROW_COLS[colIdx + (e.shiftKey ? -1 : 1)];
                                  if (nextCol) setSelectedCell({ rowIdx: idx, colKey: nextCol.key });
                                  else setSelectedCell({ rowIdx: idx + (e.shiftKey ? -1 : 1), colKey: ROW_COLS[e.shiftKey ? ROW_COLS.length - 1 : 0].key });
                                }
                              }}
                              onBlur={(e) => {
                                if (!e.relatedTarget || !(e.relatedTarget as HTMLElement).dataset.fillHandle) {
                                  setSelectedCell(null);
                                }
                              }}
                              className="absolute inset-0 w-full h-full px-1.5 text-xs font-mono bg-white dark:bg-zinc-900 border-2 border-blue-500 outline-none z-10"
                            />
                          ) : (
                            <div className="px-1.5 py-1 text-xs font-mono truncate text-right select-none cursor-default">
                              {col.type === "text" ? <span className="text-left block">{displayVal}</span> : displayVal}
                            </div>
                          )}
                          {/* Fill handle — shown on selected cell */}
                          {isSelected && (
                            <div
                              data-fill-handle="1"
                              title="Drag to fill down"
                              className="absolute bottom-0 right-0 w-3 h-3 bg-blue-500 cursor-crosshair z-20"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setDragSource({ rowIdx: idx, colKey: col.key });
                                dragEndRowRef.current = idx;
                                setDragEndRow(idx);
                              }}
                            />
                          )}
                        </td>
                      );
                    })}

                    {/* Calculated cells */}
                    <td className="py-1 pr-3 text-right font-mono tabular-nums">{fmt(row.activeIncome)}</td>
                    <td className="py-1 pr-3 text-right font-mono tabular-nums text-zinc-500">{fmt(row.passiveIncome)}</td>
                    <td className="py-1 pr-3 text-right font-mono tabular-nums text-zinc-500">{row.passivePct.toFixed(0)}%</td>
                    <td className="py-1 pr-3 text-right font-mono tabular-nums">{fmt(row.totalIncome)}</td>
                    <td className="py-1 pr-3 text-right font-mono tabular-nums text-red-500">{row.tax > 0 ? "-" : ""}{fmt(row.tax)}</td>
                    <td className="py-1 pr-3 text-right font-mono tabular-nums">{fmt(row.afterTax)}</td>
                    <td className="py-1 pr-3 text-right font-mono tabular-nums text-red-500">-{fmt(row.annualCoL)}</td>
                    <td className={"py-1 pr-3 text-right font-mono tabular-nums " + (row.savings < 0 ? "text-red-500" : "text-green-600")}>{fmt(row.savings)}</td>
                    <td className="py-1 text-right font-mono tabular-nums font-semibold">{fmt(row.netWorth)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
