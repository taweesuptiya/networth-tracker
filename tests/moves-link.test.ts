import { test } from "node:test";
import assert from "node:assert/strict";
import { applyRelease, findMoveOut, flagUnlinked, linkCardPayments, linkOrCreateMoveIn, planRelease } from "../src/lib/moves/link.ts";

// A tiny in-memory stand-in for the database calls link.ts makes.
type Row = Record<string, unknown> & { id: string };
function fakeDb(rows: Row[], other: Record<string, Row[]> = {}, down: string[] = []) {
  let made = 0;
  return {
    from(table: string) {
      const source = other[table] ?? rows;
      let gone = false;
      const tests: ((r: Row) => boolean)[] = [];
      let patch: Record<string, unknown> | null = null;
      let added: Row | null = null;
      const run = () => {
        if (down.includes(table)) return { data: null, error: { message: "down" } };
        if (added) return { data: added, error: null };
        const hit = source.filter((r) => tests.every((t) => t(r)));
        if (gone) hit.forEach((r) => source.splice(source.indexOf(r), 1));
        if (patch) hit.forEach((r) => Object.assign(r, patch));
        return { data: hit.map((r) => ({ ...r })), error: null };
      };
      const where = (t: (r: Row) => boolean) => (tests.push(t), q);
      const q = {
        select: () => q,
        order: () => q,
        limit: () => q,
        single: async () => run(),
        delete: () => ((gone = true), q),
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

const accounts: Row[] = [{ id: "kbank", workspace_id: "personal" }, { id: "joint", workspace_id: "marriage" }];
const moveIn = (id: string, account_id: string | null): Row => ({ id, workspace_id: "marriage", account_id, tx_type: "transfer_in", linked_tx_id: "home" });

test("the app's own copy goes, a row from the other statement stays for a look", async () => {
  const rows = [moveIn("copy", "kbank"), moveIn("bare", null), moveIn("real", "joint"), moveIn("lost", "unknown")];
  const db = fakeDb(rows, { accounts });
  const plan = await planRelease(db, ["copy", "bare", "real", "lost"]);
  assert.deepEqual(plan, { remove: ["copy", "bare"], keep: ["real", "lost"] });
  assert.equal(await applyRelease(db, plan), null);
  assert.deepEqual(rows.map((r) => [r.id, r.linked_tx_id, r.needs_review]), [["real", null, true], ["lost", null, true]]);
});

test("rows picked together are left out of the plan", async () => {
  assert.deepEqual(await planRelease(fakeDb([moveIn("copy", "kbank")], { accounts }), ["copy"], new Set(["copy"])), { remove: [], keep: [] });
});

test("a failed read never leads to a delete, a second deposit or income", async () => {
  const rows = [housing(), moveIn("real", "joint")];
  await assert.rejects(planRelease(fakeDb(rows, { accounts }, ["accounts"]), ["real"]));
  await assert.rejects(planRelease(fakeDb(rows, { accounts }, ["transactions"]), ["real"]));
  await assert.rejects(findMoveOut(fakeDb(rows, {}, ["transactions"]), "marriage", { occurred_at: "2026-12-29", amount: 80000 }, ["personal"], new Set()));
  const src = rows[0] as never as Parameters<typeof linkOrCreateMoveIn>[1];
  assert.equal(await linkOrCreateMoveIn(fakeDb(rows, {}, ["transactions"]), { ...src }, "marriage"), "failed");
  assert.equal(rows.length, 2);
});

test("a transfer with no other side is marked for a look, a linked one is left alone", async () => {
  const rows = [housing(), housing({ id: "done", linked_tx_id: "dep" })];
  await flagUnlinked(fakeDb(rows), "home");
  await flagUnlinked(fakeDb(rows), "done");
  assert.deepEqual(rows.map((r) => !!r.needs_review), [true, false]);
});
