import type { FiledTx, Outcome } from "@/lib/rule-ideas";
import { classify, type CategoryAlias, type Rule } from "@/lib/tx-rules";

export type RuleAccount = { id: string; type: string };

// Asks the import code itself what it would do with a saved payment today.
export function ruleOutcome(
  rules: Rule[],
  aliases: (CategoryAlias & { workspace_id: string })[],
  accounts: RuleAccount[]
): (t: FiledTx & { account_id: string | null }) => Outcome {
  const typeOf = new Map(accounts.map((a) => [a.id, a.type as "savings" | "credit_card" | "cash"]));
  return (t) => {
    const type = typeOf.get(t.account_id ?? "");
    const own = rules
      .filter((r) => r.workspace_id === t.workspace_id)
      // With no account on the row, any rule might have applied to it.
      .map((r) => (type ? r : { ...r, applies_to_account_type: "all" as const }));
    const [res] = classify(
      [{ date: t.occurred_at, description: t.description ?? "", amount: Number(t.amount), currency: "", direction: t.direction }],
      own,
      type ?? "savings",
      { aliases: aliases.filter((a) => a.workspace_id === t.workspace_id) }
    );
    const rule = own.find((r) => r.id === res.matched_rule_id);
    return rule ? { tx_type: res.tx_type, category: res.category ?? null, priority: rule.priority } : null;
  };
}
