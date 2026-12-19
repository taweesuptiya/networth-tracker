"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

export type PortfolioSnapshot = {
  month: string;
  asset_id: string;
  value: number;
  currency: string;
};

export type AssetMeta = {
  id: string;
  name: string;
  type: string;
};

const TYPE_COLORS: Record<string, string> = {
  fund: "#7c3aed",
  stock: "#0ea5e9",
  cash: "#10b981",
  house: "#f59e0b",
  bond: "#3b82f6",
  crypto: "#ef4444",
  pvd: "#8b5cf6",
  ssf: "#06b6d4",
  rmf: "#6366f1",
  other: "#64748b",
};

function typeColor(type: string): string {
  return TYPE_COLORS[type.toLowerCase()] ?? TYPE_COLORS.other;
}

const fmt = (n: number) =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(1)}M`
    : n >= 1_000
      ? `${(n / 1_000).toFixed(0)}K`
      : String(Math.round(n));

export function PortfolioHistoryChart({
  snapshots,
  filledMonths = [],
  assets,
  baseCurrency,
  usdToThb,
}: {
  snapshots: PortfolioSnapshot[];
  filledMonths?: string[]; // "YYYY-MM" months where a missing value was carried forward
  assets: AssetMeta[];
  baseCurrency: string;
  usdToThb: number;
}) {
  if (snapshots.length === 0) {
    return (
      <p className="text-sm text-ink-subtle italic py-4">
        No historical data yet — the daily refresh will start building this chart.
      </p>
    );
  }

  const assetById = new Map(assets.map((a) => [a.id, a]));

  // Aggregate: for each month, group by asset type
  const monthTypes = new Map<string, Map<string, number>>();
  for (const s of snapshots) {
    const meta = assetById.get(s.asset_id);
    if (!meta) continue;
    const type = meta.type;
    const raw = Number(s.value);
    const v =
      s.currency === "USD" && baseCurrency === "THB"
        ? raw * usdToThb
        : s.currency === "THB" && baseCurrency === "USD"
          ? raw / usdToThb
          : raw;
    const m = String(s.month).slice(0, 7);
    if (!monthTypes.has(m)) monthTypes.set(m, new Map());
    const byType = monthTypes.get(m)!;
    byType.set(type, (byType.get(type) ?? 0) + v);
  }

  // Collect all types and months (last 13 months)
  const allMonths = Array.from(monthTypes.keys()).sort().slice(-13);
  const allTypes = Array.from(
    new Set(
      Array.from(monthTypes.values()).flatMap((m) => Array.from(m.keys()))
    )
  ).sort();

  const chartData = allMonths.map((m) => {
    const byType = monthTypes.get(m) ?? new Map<string, number>();
    const row: Record<string, string | number> = {
      month: new Date(m + "-01").toLocaleDateString("en-GB", {
        month: "short",
        year: "2-digit",
      }),
    };
    for (const t of allTypes) {
      row[t] = byType.get(t) ?? 0;
    }
    return row;
  });

  if (chartData.length < 2) {
    return (
      <p className="text-sm text-ink-subtle italic py-4">
        Not enough data yet — come back after a few months of daily refreshes.
      </p>
    );
  }

  const filledLabel = filledMonths
    .filter((m) => allMonths.includes(m))
    .map((m) => new Date(m + "-01").toLocaleDateString("en-GB", { month: "short", year: "numeric" }))
    .join(", ");

  return (
    <>
    <div className="h-52">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <defs>
            {allTypes.map((t) => (
              <linearGradient key={t} id={`grad-${t}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={typeColor(t)} stopOpacity={0.4} />
                <stop offset="95%" stopColor={typeColor(t)} stopOpacity={0.05} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.15)" />
          <XAxis
            dataKey="month"
            tick={{ fontSize: 10, fill: "var(--color-ink-faint, #9ca3af)" }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tickFormatter={fmt}
            tick={{ fontSize: 10, fill: "var(--color-ink-faint, #9ca3af)" }}
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <Tooltip
            formatter={(value, name) => [
              `${fmt(Number(value ?? 0))} ${baseCurrency}`,
              String(name),
            ]}
            contentStyle={{
              background: "var(--color-paper, #fff)",
              border: "1px solid var(--color-paper-border, #e5e7eb)",
              borderRadius: "8px",
              fontSize: "12px",
            }}
          />
          <Legend
            formatter={(value) => (
              <span style={{ fontSize: 11, textTransform: "capitalize" }}>{value}</span>
            )}
          />
          {allTypes.map((t) => (
            <Area
              key={t}
              type="monotone"
              dataKey={t}
              stackId="1"
              stroke={typeColor(t)}
              fill={`url(#grad-${t})`}
              strokeWidth={1.5}
              dot={false}
              activeDot={{ r: 3 }}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
    {filledLabel && (
      <p className="text-xs text-ink-subtle mt-2">
        Some holdings have no saved value for {filledLabel}, so their previous month&apos;s value
        is used.
      </p>
    )}
    </>
  );
}
