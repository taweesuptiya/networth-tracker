import test from "node:test";
import assert from "node:assert/strict";
import { categoryRows, joinError, sameWord } from "../src/lib/category-join.ts";

const tx = (category: string | null, amount = 10, workspace_id = "a", tx_type = "expense") => ({ category, amount, workspace_id, tx_type });
const rows = (transactions: ReturnType<typeof tx>[], budgetLabels: string[] = [], aliases: { workspace_id: string; alias: string; category: string }[] = []) =>
  categoryRows({ workspaceId: "a", transactions, aliases, budgetLabels });

test("a plural is the same word, a longer name is not", () => {
  assert.ok(sameWord("Hobby Club", "hobby clubs "));
  assert.ok(!sameWord("Pets", "Joint pets"));
});

test("rows still under a renamed category point to the new name", () => {
  const out = rows([tx("Bus"), tx("Bus", 4, "a", "reimbursement"), tx("Getting around")], [], [
    { workspace_id: "a", alias: "bus", category: "Getting around" },
    { workspace_id: "b", alias: "Getting around", category: "Other" },
  ]);
  assert.deepEqual(out[0], { name: "Bus", rows: 2, spent: 6, budgeted: false, into: "Getting around", why: "alias" });
  assert.equal(out[1].into, null);
});

test("the budget's spelling wins over the one used most", () => {
  const out = rows([tx("Pets"), tx("Pets"), tx("Pet")], ["Pet"]);
  assert.equal(out.find((r) => r.name === "Pets")?.into, "Pet");
  assert.equal(out.find((r) => r.name === "Pet")?.into, null);
});

test("with no budget line, the name used most in any workspace wins", () => {
  const out = rows([tx("Pets"), tx("Pet", 1, "b"), tx("Pet", 1, "b")]);
  assert.deepEqual(out.map((r) => [r.name, r.into, r.why]), [["Pets", "Pet", "spelling"]]);
});

test("transfers, income and rows with no category are left out", () => {
  assert.deepEqual(rows([tx(null), tx(" "), tx("Move", 5, "a", "transfer"), tx("Pay", 5, "a", "income")]), []);
});

test("joins that would loop or hide a budget line are refused", () => {
  const aliases = [{ alias: "Bus", category: "Getting around" }];
  assert.equal(joinError("Bus", "Getting around", aliases, false), null);
  assert.match(joinError("Train", "Bus", aliases, false)!, /itself renamed/);
  assert.match(joinError("Bus", "Train", aliases, false)!, /already set/);
  assert.match(joinError("Pets", "Fun", aliases, true)!, /budget line/);
  assert.ok(joinError("Pets", "Pets", [], false));
  assert.ok(joinError("Pets", " ", [], false));
});
