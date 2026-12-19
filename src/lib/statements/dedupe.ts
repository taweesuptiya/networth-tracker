// Duplicate check for the daily auto-import (lib/statements/auto-import.ts).
// No imports, so tests can load it directly.

// Same amount + direction within this many days counts as the same row
// (card statements use posting dates, alerts use transaction dates).
export const DEDUPE_WINDOW_DAYS = 6;

export type ExistingRow = { occurred_at: string; amount: number; direction: string; tx_type?: string | null };
export type CandidateRow = { occurred_at: string; amount: number; direction: string; tx_type?: string | null };
export type Period = { start: string; end: string };

// Card bill payments only match their own kind (or a row filed as an ordinary
// expense), so a card purchase isn't mistaken for the bank-side payment of the
// same amount. Transfers count as ordinary rows: older imports filed many
// person-to-person transfers as transfer/transfer_in and others as expenses.
const MOVE_TYPES = new Set(["cc_payment", "cc_payment_received"]);
function kindOf(txType: string | null | undefined) {
  return txType && MOVE_TYPES.has(txType) ? txType : "normal";
}

export function dayNum(d: string) {
  return Math.floor(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86_400_000);
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;

// The statement's own period: the parsed one when it looks valid and covers
// every row, otherwise the first and last row dates.
export function statementPeriod(
  parsed: { start?: string; end?: string } | null | undefined,
  rowDates: string[]
): Period | null {
  const days = rowDates.filter((d) => ISO_DAY.test(d)).map((d) => d.slice(0, 10)).sort();
  if (days.length === 0) return null;
  const first = days[0];
  const last = days[days.length - 1];
  const ps = parsed?.start && ISO_DAY.test(parsed.start) ? parsed.start.slice(0, 10) : null;
  const pe = parsed?.end && ISO_DAY.test(parsed.end) ? parsed.end.slice(0, 10) : null;
  return {
    start: ps && ps <= first ? ps : first,
    end: pe && pe >= last ? pe : last,
  };
}

// Returns a flag per candidate: true = already in the tracker (skip).
// Each existing row can only cover one candidate, so two real 65-baht
// coffees on the same day aren't both swallowed by one stored row.
//
// Pass 1 matches the exact date. Pass 2 allows up to windowDays apart, but
// only against stored rows dated inside this statement's own period: those are
// rows this statement should contain (an alert or e-receipt may have stored
// them under another date). A stored row from before or after the period
// belongs to another statement, so a 65-baht coffee on 25 Nov in last month's
// statement can't swallow a real 65-baht coffee on 28 Nov in this one.
// With no period given, pass 2 uses every stored row (the old behaviour).
//
// bankSide: the statement is a bank (savings) statement. Banks often describe a
// card bill payment as a plain "pay for goods/services" debit, so an ordinary
// debit there may also match a stored card bill payment (cc_payment) of the
// same amount, on the same date or (inside the period) within windowDays.
// Card statements never do this, so a card purchase isn't taken for the
// bank-side payment of the same amount.
//
// Also on bank statements: one debit can pay for several fund buys that were
// stored one by one (e.g. a 240,000 Finnomena debit for buys of 100,000 +
// 90,000 + 50,000). An unmatched debit is a duplicate when it equals the sum
// of stored asset_buy rows within windowDays (same-date rows first).
export function markDuplicates(
  candidates: CandidateRow[],
  existing: ExistingRow[],
  windowDays = DEDUPE_WINDOW_DAYS,
  period: Period | null = null,
  bankSide = false
): boolean[] {
  const pStart = period ? dayNum(period.start) : -Infinity;
  const pEnd = period ? dayNum(period.end) : Infinity;
  const pool = new Map<string, number[]>();
  // Stored fund buys (asset_buy debits), for the bank-side sum match below.
  const buys: { day: number; cents: number; used: boolean }[] = [];
  for (const e of existing) {
    if (bankSide && e.tx_type === "asset_buy" && e.direction === "debit") {
      buys.push({ day: dayNum(String(e.occurred_at)), cents: Math.round(Number(e.amount) * 100), used: false });
      continue;
    }
    const k = `${Math.round(Number(e.amount) * 100)}|${e.direction}|${kindOf(e.tx_type)}`;
    const list = pool.get(k) ?? [];
    list.push(dayNum(String(e.occurred_at)));
    pool.set(k, list);
  }
  const flags = candidates.map(() => false);
  // Exact-date matches first, then nearby dates.
  for (const pass of [0, windowDays]) {
    candidates.forEach((c, i) => {
      if (flags[i]) return;
      const base = `${Math.round(Number(c.amount) * 100)}|${c.direction}`;
      const kind = kindOf(c.tx_type);
      // A purchase only matches stored purchases; a payment/transfer may also
      // match a stored row that was filed as an ordinary expense or income.
      const keys =
        kind === "normal"
          ? bankSide && c.direction === "debit"
            ? [`${base}|normal`, `${base}|cc_payment`]
            : [`${base}|normal`]
          : [`${base}|${kind}`, `${base}|normal`];
      const d = dayNum(c.occurred_at);
      for (const key of keys) {
        const list = pool.get(key);
        if (!list || list.length === 0) continue;
        let best = -1;
        let bestGap = Infinity;
        list.forEach((ed, j) => {
          const gap = Math.abs(ed - d);
          if (gap > pass || gap >= bestGap) return;
          if (pass > 0 && (ed < pStart || ed > pEnd)) return;
          best = j;
          bestGap = gap;
        });
        if (best >= 0) {
          list.splice(best, 1);
          flags[i] = true;
          return;
        }
      }
      if (flags[i] || !bankSide || c.direction !== "debit" || buys.length === 0) return;
      // A single stored fund buy of the same amount, or several that add up to it.
      const cents = Math.round(Number(c.amount) * 100);
      const near = buys
        .map((b, j) => ({ b, j, gap: Math.abs(b.day - d) }))
        .filter(({ b, gap }) => !b.used && gap <= pass && (pass === 0 || (b.day >= pStart && b.day <= pEnd)))
        .sort((x, y) => x.gap - y.gap)
        .slice(0, 12);
      const pick = subsetSum(near.map((x) => x.b.cents), cents);
      if (pick) {
        pick.forEach((k) => (near[k].b.used = true));
        flags[i] = true;
      }
    });
  }
  return flags;
}

// Indexes of a subset of `values` adding up exactly to `target`, fewest items
// first; null if none. Small inputs only (at most 12 values).
function subsetSum(values: number[], target: number): number[] | null {
  const n = values.length;
  let best: number[] | null = null;
  for (let mask = 1; mask < 1 << n; mask++) {
    let sum = 0;
    const idx: number[] = [];
    for (let k = 0; k < n; k++) {
      if (mask & (1 << k)) {
        sum += values[k];
        idx.push(k);
      }
    }
    if (sum === target && (!best || idx.length < best.length)) best = idx;
  }
  return best;
}
