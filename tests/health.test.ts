import { test } from "node:test";
import assert from "node:assert/strict";
import {
  daysBetween,
  checkPrices,
  checkManualValues,
  checkStatementImport,
  checkAccounts,
  checkCategories,
  checkDuplicates,
  checkSnapshots,
  findPossibleDuplicates,
  runHealthChecks,
  type HealthInput,
} from "../src/lib/health.ts";

const W1 = "w1";
const base = (over: Partial<HealthInput> = {}): HealthInput => ({
  today: "2026-12-24",
  workspaces: [{ id: W1, name: "Personal" }],
  assets: [],
  lastPriceAt: {},
  accounts: [],
  transactions: [],
  connections: [],
  imports: [],
  snapshots: [],
  ...over,
});
const tx = (over: Partial<HealthInput["transactions"][number]> = {}) => ({
  workspace_id: W1,
  account_id: "a1",
  occurred_at: "2026-12-20",
  amount: 100,
  direction: "debit",
  tx_type: "expense",
  category: "Dining",
  needs_review: false,
  ...over,
});

test("daysBetween counts calendar days and ignores the time", () => {
  assert.equal(daysBetween("2026-12-20", "2026-12-24"), 4);
  assert.equal(daysBetween("2026-12-23T23:59:00+00:00", "2026-12-24"), 1);
});

test("prices: fresh, stale and missing", () => {
  const input = base({
    assets: [
      { id: "f1", workspace_id: W1, name: "Fresh", price_source: "finnomena", updated_at: null },
      { id: "f2", workspace_id: W1, name: "Stale", price_source: "finnomena", updated_at: null },
      { id: "f3", workspace_id: W1, name: "Old", price_source: "yahoo", updated_at: null },
      { id: "f4", workspace_id: W1, name: "None", price_source: "yahoo", updated_at: null },
      { id: "m1", workspace_id: W1, name: "Manual", price_source: "manual", updated_at: null },
    ],
    lastPriceAt: { f1: "2026-12-22T10:00:00Z", f2: "2026-12-15T10:00:00Z", f3: "2026-11-01" },
  });
  const c = checkPrices(input);
  assert.equal(c.status, "bad");
  assert.equal(c.items.length, 3);
  assert.match(c.summary, /^1 of 4/);
  assert.ok(c.items.some((i) => i.startsWith("Stale")));
  assert.ok(!c.items.some((i) => i.startsWith("Fresh")));
});

test("prices: only a warning when the worst is under two weeks", () => {
  const c = checkPrices(
    base({
      assets: [{ id: "f2", workspace_id: W1, name: "Stale", price_source: "finnomena", updated_at: null }],
      lastPriceAt: { f2: "2026-12-15" },
    })
  );
  assert.equal(c.status, "warn");
});

test("manual values older than 45 days are listed", () => {
  const c = checkManualValues(
    base({
      assets: [
        { id: "m1", workspace_id: W1, name: "Loan to friend", price_source: "manual", updated_at: "2026-11-01T00:00:00Z" },
        { id: "m2", workspace_id: W1, name: "Condo", price_source: null, updated_at: "2026-12-19T00:00:00Z" },
      ],
    })
  );
  assert.equal(c.status, "warn");
  assert.deepEqual(c.items, ["Loan to friend (Personal): set 2026-11-01 (53 days ago)"]);
});

test("statement import: no connection, late run, error, unsaved files", () => {
  assert.equal(checkStatementImport(base(), "2026-12-24T03:00:00Z").status, "warn");
  const ok = checkStatementImport(
    base({ connections: [{ email: "me", last_run_at: "2026-12-23T03:22:00Z", last_error: null }] }),
    "2026-12-24T03:00:00Z"
  );
  assert.equal(ok.status, "ok");
  const late = checkStatementImport(
    base({ connections: [{ email: "me", last_run_at: "2026-12-21T03:00:00Z", last_error: null }] }),
    "2026-12-24T03:00:00Z"
  );
  assert.equal(late.status, "bad");
  const err = checkStatementImport(
    base({
      connections: [{ email: "me", last_run_at: "2026-12-24T02:00:00Z", last_error: "invalid_grant" }],
      imports: [{ status: "locked", attachment_name: "x.pdf", created_at: "2026-12-20T00:00:00Z" }],
    }),
    "2026-12-24T03:00:00Z"
  );
  assert.equal(err.status, "bad");
  assert.equal(err.items.length, 2);
});

test("accounts: silent ones and ones with no rows", () => {
  const c = checkAccounts(
    base({
      accounts: [
        { id: "a1", workspace_id: W1, name: "KBank" },
        { id: "a2", workspace_id: W1, name: "UOB" },
        { id: "a3", workspace_id: W1, name: "Empty" },
      ],
      transactions: [tx({ account_id: "a1" }), tx({ account_id: "a2", occurred_at: "2026-10-01" }), tx({ account_id: "a2", occurred_at: "2026-11-01" })],
    })
  );
  assert.equal(c.status, "warn");
  assert.deepEqual(c.items, [
    "UOB (Personal): nothing since 2026-11-01 (53 days)",
    "Empty (Personal): no transactions yet",
  ]);
});

test("categories: transfers don't need one; review flags counted", () => {
  const c = checkCategories(
    base({
      transactions: [
        tx({ category: null }),
        tx({ category: " " }),
        tx({ tx_type: "transfer", category: null }),
        tx({ needs_review: true }),
      ],
    })
  );
  assert.equal(c.summary, "2 rows without a category, 1 flagged for review");
});

test("duplicates: same account, day, amount, direction within 90 days", () => {
  const input = base({
    transactions: [
      tx(),
      tx({ amount: 100.001 }),
      tx({ account_id: "a2" }),
      tx({ direction: "credit" }),
      tx({ occurred_at: "2026-08-01" }),
      tx({ occurred_at: "2026-08-01" }),
    ],
  });
  const d = findPossibleDuplicates(input);
  assert.deepEqual(d, [{ key: "w1|a1|2026-12-20|100.00|debit", count: 2 }]);
  assert.equal(checkDuplicates(input).status, "warn");
});

test("snapshots: workspace behind or empty", () => {
  const c = checkSnapshots(
    base({
      workspaces: [
        { id: W1, name: "Personal" },
        { id: "w2", name: "Marriage" },
      ],
      snapshots: [{ workspace_id: W1, recorded_at: "2026-12-24T02:03:00Z" }],
    })
  );
  assert.deepEqual(c.items, ["Marriage: no daily net worth saved yet"]);
});

test("runHealthChecks returns every check once", () => {
  const ids = runHealthChecks(base(), "2026-12-24T03:00:00Z").map((c) => c.id);
  assert.deepEqual(ids, ["import", "prices", "accounts", "categories", "duplicates", "manual", "snapshots"]);
});
