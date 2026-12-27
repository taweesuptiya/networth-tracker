"use client";

import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from "recharts";

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#64748b"];

export function AllocationChart({
  data,
  baseCurrency,
}: {
  data: { type: string; value: number }[];
  baseCurrency: string;
}) {
  if (data.length === 0) return null;
  const total = data.reduce((s, d) => s + d.value, 0);

  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="type"
              outerRadius={90}
              innerRadius={54}
            >
              {data.map((_, i) => (
                <Cell key={i} fill={COLORS[i % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              formatter={(v) =>
                `${Number(v ?? 0).toLocaleString("en-US", { maximumFractionDigits: 0 })} ${baseCurrency}`
              }
            />
            {/* Shares sit in the legend: beside the ring they were cut off on narrow cards. */}
            <Legend
              formatter={(name) => {
                const v = data.find((d) => d.type === name)?.value ?? 0;
                return `${name} ${total > 0 ? ((v / total) * 100).toFixed(0) : 0}%`;
              }}
            />
          </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
