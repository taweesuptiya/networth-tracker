import { test } from "node:test";
import assert from "node:assert/strict";
import { lastMonths, summarizeCoverage, type CoverageTx } from "../src/lib/coverage.ts";

const tx = (account_id: string | null, month: string, tx_type = "expense"): CoverageTx => ({ account_id, workspace_id: "p", occurred_at: `${month}-10`, tx_type });
const run = (transactions: CoverageTx[], type = "credit_card") =>
  summarizeCoverage({ transactions, today: "2026-12-25", accounts: [{ id: "a", name: "Card", type, workspace_id: "p" }], workspaces: [{ id: "p", name: "Personal" }, { id: "m", name: "Marriage" }] });

test("twelve months end with this one, across a year boundary", () => {
  assert.deepEqual([lastMonths("2026-12-25")[0], lastMonths("2026-12-25")[11]], ["2026-01", "2026-12"]);
  assert.deepEqual(lastMonths("2026-02-28", 3), ["2025-12", "2026-01", "2026-02"]);
});

test("a month with nothing between two that have records is empty", () => {
  const s = run([tx("a", "2026-03"), tx("a", "2026-03"), tx("a", "2026-06")]);
  assert.deepEqual([s.accounts[0].cells[2].count, s.empty, s.accounts[0].last], [2, 2, "2026-06"]);
  assert.deepEqual(s.accounts[0].cells.map((c) => c.state).slice(0, 7), ["outside", "outside", "ok", "empty", "empty", "ok", "outside"]);
});

test("records before the months shown still count as the start", () => {
  assert.equal(run([tx("a", "2025-06"), tx("a", "2026-02")]).empty, 1);
});

test("a card with a bill paid but no purchase is flagged, a bank account is not", () => {
  assert.equal(run([tx("a", "2026-08", "cc_payment_received")]).billOnly, 1);
  assert.equal(run([tx("a", "2026-08", "cc_payment_received"), tx("a", "2026-08")]).billOnly, 0);
  assert.equal(run([tx("a", "2026-08", "cc_payment_received")], "savings").billOnly, 0);
});

test("rows with no account are listed per workspace and are never gaps", () => {
  const s = run([tx(null, "2026-03"), tx(null, "2026-06"), tx(null, "2025-01")]);
  assert.deepEqual(s.noAccount.map((r) => r.name), ["No account (Personal)"]);
  assert.deepEqual([s.noAccountCount, s.empty, s.accounts[0].last], [2, 0, null]);
});
