import { test } from "node:test";
import assert from "node:assert/strict";
import { findMoveOut, linkCardPayments, linkOrCreateMoveIn } from "../src/lib/moves/link.ts";

// A tiny in-memory stand-in for the database calls link.ts makes.
type Row = Record<string, unknown> & { id: string };
function fakeDb(rows: Row[]) {
  let made = 0;
  return {
    from() {
      const tests: ((r: Row) => boolean)[] = [];
      let patch: Record<string, unknown> | null = null;
      let added: Row | null = null;
      const run = () => {
        if (added) return { data: added, error: null };
        const hit = rows.filter((r) => tests.every((t) => t(r)));
        if (patch) hit.forEach((r) => Object.assign(r, patch));
        return { data: hit.map((r) => ({ ...r })), error: null };
      };
      const where = (t: (r: Row) => boolean) => (tests.push(t), q);
      const q = {
        select: () => q,
        order: () => q,
        limit: () => q,
        single: async () => run(),
        update: (p: Record<string, unknown>) => ((patch = p), q),
        insert: (r: Record<string, unknown>) => ((added = { ...r, id: `made-${++made}` }), rows.push(added), q),
        eq: (c: string, v: unknown) => where((r) => r[c] === v),
        neq: (c: string, v: unknown) => where((r) => r[c] !== v),
        is: (c: string, v: unknown) => where((r) => (r[c] ?? null) === v),
        in: (c: string, v: unknown[]) => where((r) => v.includes(r[c])),
        gte: (c: string, v: string) => where((r) => String(r[c]) >= v),
        lte: (c: string, v: string) => where((r) => String(r[c]) <= v),
        then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
      };
      return q;
    },
  } as never;
}
const housing = (over: Record<string, unknown> = {}): Row => ({
  id: "home", workspace_id: "personal", occurred_at: "2026-12-28", description: "To KTB TAWEESUP", amount: 80000,
  currency: "THB", direction: "debit", tx_type: "expense", category: "Housing", account_id: "kbank",
  target_workspace_id: "marriage", linked_tx_id: null, ...over,
});

test("a deposit finds the housing expense that sent it", async () => {
  const rows = [housing({ id: "rent", target_workspace_id: null }), housing()];
  const credit = { occurred_at: "2026-12-29", amount: 80000 };
  assert.equal(await findMoveOut(fakeDb(rows), "marriage", credit, ["personal", "marriage"], new Set()), "home");
  // Already linked: not matched again.
  assert.equal(await findMoveOut(fakeDb([housing({ linked_tx_id: "x" })]), "marriage", credit, ["personal", "marriage"], new Set()), null);
});

test("a housing expense links to a deposit already there, and stays an expense", async () => {
  const deposit: Row = { id: "dep", workspace_id: "marriage", occurred_at: "2026-12-28", amount: 80000, direction: "credit", tx_type: "income", linked_tx_id: null };
  const rows = [housing(), deposit];
  assert.equal(await linkOrCreateMoveIn(fakeDb(rows), { ...(rows[0] as never as Parameters<typeof linkOrCreateMoveIn>[1]) }, "marriage"), "linked");
  assert.equal(deposit.tx_type, "transfer_in");
  assert.equal(deposit.linked_tx_id, "home");
  assert.equal(rows[0].linked_tx_id, "dep");
  assert.equal(rows[0].tx_type, "expense");
});

test("money sent to another workspace is never taken for a card payment", async () => {
  const card: Row = { id: "card", workspace_id: "personal", occurred_at: "2026-12-28", amount: 80000, direction: "credit", tx_type: "cc_payment_received", linked_tx_id: null };
  const rows = [housing(), card];
  assert.equal(await linkCardPayments(fakeDb(rows), ["home", "card"]), 0);
  assert.equal(rows[0].tx_type, "expense");
});
