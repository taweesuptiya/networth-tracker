"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type FuturePoint = { year: number; age: number; plan: number; a: number | null; b: number | null };
type Key = "plan" | "a" | "b";

const short = (n: number) => {
  const m = n / 1e6;
  return Math.abs(m) >= 1000 ? `${(m / 1000).toFixed(1)}B` : `${m.toFixed(Math.abs(m) < 10 ? 1 : 0)}M`;
};
const COLOR: Record<Key, string> = { plan: "var(--future-plan)", a: "var(--future-a)", b: "var(--future-b)" };
const axisTick = { fontSize: 11, fill: "var(--ink-subtle)" };

export function WhatIfChart({ data, names, currency }: { data: FuturePoint[]; names: { key: Key; name: string }[]; currency: string }) {
  return (
    <div className="card-surface rounded-2xl p-5 future-chart">
      <style>{`
        .future-chart { --future-plan: #257de0; --future-a: #f47230; --future-b: #00b894; }
        @media (prefers-color-scheme: dark) { .future-chart { --future-plan: #338ced; --future-a: #e76624; --future-b: #00a888; } }
      `}</style>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 mb-3 text-xs text-ink-subtle" aria-label="Lines">
        {names.map((n) => (
          <li key={n.key} className="flex items-center gap-2">
            <span className="w-4 h-0.5 rounded" style={{ background: COLOR[n.key] }} aria-hidden="true" />
            {n.name}
          </li>
        ))}
      </ul>
      <ResponsiveContainer width="100%" height={280}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--rule)" vertical={false} />
          <XAxis dataKey="age" tick={axisTick} tickLine={false} axisLine={{ stroke: "var(--rule)" }} minTickGap={24} />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => short(Number(v))} />
          <Tooltip
            cursor={{ stroke: "var(--ink-faint)", strokeWidth: 1 }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as FuturePoint | undefined;
              if (!active || !p) return null;
              return (
                <div className="bg-card border rounded-lg shadow-lg px-3 py-2 text-xs tabular">
                  <div className="font-medium mb-1">
                    Age {p.age}, {p.year}
                  </div>
                  {names.map((n) => (
                    <div key={n.key} className="flex items-center gap-2">
                      <span className="w-3 h-0.5 rounded" style={{ background: COLOR[n.key] }} aria-hidden="true" />
                      {n.name}: {p[n.key] == null ? "—" : `${short(p[n.key]!)} ${currency}`}
                    </div>
                  ))}
                </div>
              );
            }}
          />
          {names.map((n) => (
            <Line
              key={n.key}
              type="linear"
              dataKey={n.key}
              stroke={COLOR[n.key]}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
