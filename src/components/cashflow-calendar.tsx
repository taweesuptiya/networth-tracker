"use client";

import Link from "next/link";

export type ProjectedItem = {
  key: string;
  description: string;
  avgAmount: number;
  direction: "credit" | "debit";
  txType: string;
  category: string | null;
  likelyDay: number;
  projectedMonth: string; // "YYYY-MM"
  alreadyOccurred: boolean;
};

const fmt = (n: number) =>
  Math.round(n).toLocaleString("en-US", { maximumFractionDigits: 0 });

function dayLabel(d: number): string {
  const s = d === 1 || d === 21 || d === 31 ? "st"
    : d === 2 || d === 22 ? "nd"
    : d === 3 || d === 23 ? "rd"
    : "th";
  return `${d}${s}`;
}

export function CashflowCalendar({
  items,
  baseCurrency,
  currentMonth,
}: {
  items: ProjectedItem[];
  baseCurrency: string;
  currentMonth: string; // "YYYY-MM"
}) {
  const thisMonth = items.filter(
    (i) => i.projectedMonth === currentMonth && !i.alreadyOccurred
  );
  const nextMonthKey = (() => {
    const [y, m] = currentMonth.split("-").map(Number);
    return m === 12
      ? `${y + 1}-01`
      : `${y}-${String(m + 1).padStart(2, "0")}`;
  })();
  const nextMonth = items.filter((i) => i.projectedMonth === nextMonthKey);

  const thisMonthExpected = thisMonth
    .filter((i) => i.direction === "debit")
    .reduce((s, i) => s + i.avgAmount, 0);
  const thisMonthIncoming = thisMonth
    .filter((i) => i.direction === "credit")
    .reduce((s, i) => s + i.avgAmount, 0);

  if (items.length === 0) {
    return (
      <p className="text-sm text-ink-subtle italic">
        No recurring items detected yet. Add more transactions to start seeing patterns.
      </p>
    );
  }

  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <h2 className="display italic text-xl leading-none">Cash Flow</h2>
        <Link href="/cash-ahead" className="text-xs underline text-ink-subtle hover:text-ink">
          Day by day
        </Link>
      </div>
      <p className="text-xs text-ink-subtle mb-4">What usually repeats each month in this workspace.</p>

      {/* Summary row */}
      {(thisMonthExpected > 0 || thisMonthIncoming > 0) && (
        <div className="grid grid-cols-2 gap-3 mb-5">
          {thisMonthIncoming > 0 && (
            <div className="card-surface rounded-xl p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-faint mb-1">
                Still incoming
              </p>
              <p className="font-mono text-jade-bright text-base">
                +{fmt(thisMonthIncoming)}{" "}
                <span className="text-xs text-ink-faint">{baseCurrency}</span>
              </p>
            </div>
          )}
          {thisMonthExpected > 0 && (
            <div className="card-surface rounded-xl p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-faint mb-1">
                Still due
              </p>
              <p className="font-mono text-oxblood-bright text-base">
                −{fmt(thisMonthExpected)}{" "}
                <span className="text-xs text-ink-faint">{baseCurrency}</span>
              </p>
            </div>
          )}
        </div>
      )}

      {/* This month — not yet occurred */}
      {thisMonth.length > 0 && (
        <div className="mb-5">
          <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint mb-2">
            This month — upcoming
          </p>
          <div className="space-y-1.5">
            {thisMonth
              .sort((a, b) => a.likelyDay - b.likelyDay)
              .map((item) => (
                <CalendarRow
                  key={`${item.key}-${item.projectedMonth}`}
                  item={item}
                  baseCurrency={baseCurrency}
                />
              ))}
          </div>
        </div>
      )}

      {/* Next month */}
      {nextMonth.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-ink-subtle mb-2">
            Next month, {nextMonth.length} {nextMonth.length === 1 ? "item" : "items"}
          </summary>
          <div className="space-y-1.5">
            {nextMonth
              .sort((a, b) => a.likelyDay - b.likelyDay)
              .map((item) => (
                <CalendarRow
                  key={`${item.key}-${item.projectedMonth}`}
                  item={item}
                  baseCurrency={baseCurrency}
                  muted
                />
              ))}
          </div>
        </details>
      )}
    </div>
  );
}

function CalendarRow({
  item,
  baseCurrency,
  muted = false,
}: {
  item: ProjectedItem;
  baseCurrency: string;
  muted?: boolean;
}) {
  return (
    <div
      className={
        "flex items-center justify-between py-2 px-3 rounded-lg " +
        (muted ? "opacity-60" : "") +
        " bg-paper-darker/50"
      }
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-[10px] font-mono text-ink-faint w-8 shrink-0">
          {dayLabel(item.likelyDay)}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium truncate">{item.description}</p>
          {item.category && (
            <p className="text-[10px] text-ink-faint truncate">{item.category}</p>
          )}
        </div>
      </div>
      <span
        className={
          "text-xs font-mono shrink-0 ml-3 " +
          (item.direction === "credit" ? "text-jade-bright" : "text-oxblood-bright")
        }
      >
        {item.direction === "credit" ? "+" : "−"}
        {fmt(item.avgAmount)} {baseCurrency}
      </span>
    </div>
  );
}
