"use client";

import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Point = { date: string; balance: number };
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const short = (n: number) =>
  n === 0 ? "0" : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}K`;
const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const axisTick = { fontSize: 11, fill: "var(--ink-subtle)" };

export function CashAheadChart({ points, lowest, currency }: { points: Point[]; lowest: Point; currency: string }) {
  return (
    <div className="card-surface rounded-2xl p-5 cash-chart">
      <style>{`
        .cash-chart { --cash-line: #257de0; }
        @media (prefers-color-scheme: dark) { .cash-chart { --cash-line: #338ced; } }
      `}</style>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={points} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--rule)" vertical={false} />
          <XAxis
            dataKey="date"
            tick={axisTick}
            tickLine={false}
            axisLine={{ stroke: "var(--rule)" }}
            tickFormatter={day}
            minTickGap={40}
          />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} width={52} tickFormatter={(v) => short(Number(v))} />
          {lowest.balance < 0 && <ReferenceLine y={0} stroke="var(--ink-faint)" />}
          <Tooltip
            cursor={{ stroke: "var(--ink-faint)", strokeWidth: 1 }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as Point | undefined;
              if (!active || !p) return null;
              return (
                <div className="bg-card border rounded-lg shadow-lg px-3 py-2 text-xs tabular">
                  <div className="font-medium mb-1">{day(p.date)}</div>
                  {full(p.balance)} {currency}
                </div>
              );
            }}
          />
          <Line type="linear" dataKey="balance" stroke="var(--cash-line)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
          <ReferenceDot
            x={lowest.date}
            y={lowest.balance}
            r={5}
            fill="var(--cash-line)"
            stroke="var(--card)"
            strokeWidth={2}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
