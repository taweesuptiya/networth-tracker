"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { LoanPayment } from "@/lib/debt";

const PRINCIPAL = "var(--jade)";
const INTEREST = "var(--mustard)";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const short = (n: number) =>
  Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1e3)}K`;
const day = (iso: string, withYear = false) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: withYear ? "numeric" : undefined,
    timeZone: "UTC",
  });

const axisTick = { fontSize: 10, fill: "var(--ink-subtle)" };

function LoanTooltip({
  active,
  payload,
  show,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: LoanPayment }>;
  show: "balance" | "split";
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="bg-card border rounded-lg shadow-lg px-3 py-2 text-xs tabular">
      <div className="font-medium mb-1">
        {day(p.paidOn, true)}
        {p.estimated && " (estimate)"}
      </div>
      {show === "balance" ? (
        <div>฿{full(p.loanLeft ?? 0)} left</div>
      ) : (
        <>
          <div>Principal ฿{full(p.principal ?? 0)}</div>
          <div>Interest ฿{full(p.interest ?? 0)}</div>
        </>
      )}
    </div>
  );
}

function Swatch({ color, hollow, label }: { color: string; hollow?: boolean; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className="inline-block h-2.5 w-2.5 rounded-full border-2"
        style={{ borderColor: color, background: hollow ? "transparent" : color }}
      />
      {label}
    </span>
  );
}

export function LoanCharts({ payments }: { payments: LoanPayment[] }) {
  const balances = payments.filter((p) => p.loanLeft != null);

  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
      <div className="card-surface rounded-2xl p-5 min-w-0">
        <h2 className="display text-lg leading-tight mb-2">Home loan left after each payment</h2>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-subtle mb-3">
          <Swatch color={PRINCIPAL} label="From a bank receipt" />
          <Swatch color={PRINCIPAL} hollow label="Estimate" />
        </div>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={balances} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--rule)" vertical={false} />
              <XAxis dataKey="paidOn" tick={axisTick} tickFormatter={(v) => day(String(v))} />
              <YAxis tick={axisTick} tickFormatter={short} domain={["auto", "auto"]} width={56} />
              <Tooltip content={(p) => <LoanTooltip {...p} show="balance" />} />
              <Line
                dataKey="loanLeft"
                stroke={PRINCIPAL}
                strokeWidth={2}
                isAnimationActive={false}
                dot={({ cx, cy, payload }) => (
                  <circle
                    key={payload.id}
                    cx={cx}
                    cy={cy}
                    r={4}
                    stroke={PRINCIPAL}
                    strokeWidth={2}
                    fill={payload.estimated ? "var(--card)" : PRINCIPAL}
                  />
                )}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card-surface rounded-2xl p-5 min-w-0">
        <h2 className="display text-lg leading-tight mb-2">Where each payment went</h2>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-subtle mb-3">
          <Swatch color={PRINCIPAL} label="Principal, adds to your equity" />
          <Swatch color={INTEREST} label="Interest, paid to the bank" />
        </div>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={payments} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--rule)" vertical={false} />
              <XAxis dataKey="paidOn" tick={axisTick} tickFormatter={(v) => day(String(v))} />
              <YAxis tick={axisTick} tickFormatter={short} width={56} />
              <Tooltip
                cursor={{ fill: "var(--paper-darker)" }}
                content={(p) => <LoanTooltip {...p} show="split" />}
              />
              <Bar dataKey="principal" stackId="paid" fill={PRINCIPAL} isAnimationActive={false}>
                {payments.map((p) => (
                  <Cell key={p.id} fillOpacity={p.estimated ? 0.5 : 1} />
                ))}
              </Bar>
              <Bar dataKey="interest" stackId="paid" fill={INTEREST} isAnimationActive={false}>
                {payments.map((p) => (
                  <Cell key={p.id} fillOpacity={p.estimated ? 0.5 : 1} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-xs text-ink-subtle mt-2">
          Lighter bars are estimates worked out from the loan&apos;s rate. The rest use the
          bank&apos;s own split.
        </p>
      </div>
    </section>
  );
}
