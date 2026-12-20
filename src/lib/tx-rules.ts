// Rule engine: apply classification rules to a list of parsed transactions.
// No "@/" imports, so tests can load this file directly.

export type TxKind =
  | "auto"
  | "income"
  | "expense"
  | "transfer"
  | "transfer_in"
  | "asset_buy"
  | "asset_sell"
  | "cc_payment"
  | "cc_payment_received"
  | "reimbursement";

export type Rule = {
  id: string;
  workspace_id?: string;
  priority: number;
  pattern: string;
  match_type: "contains" | "regex";
  applies_to_account_type: "all" | "savings" | "credit_card" | "cash";
  applies_to_direction: "all" | "credit" | "debit";
  set_tx_type: TxKind;
  set_category: string | null;
  enabled: boolean;
  // Rules v2 (migration 014). All optional so older rows still work.
  min_amount?: number | null;
  max_amount?: number | null;
  // Money moved to another of your workspaces: the row becomes a transfer
  // out, and the other workspace gets (or links to) the money-in row. A rule
  // set to expense with a category keeps the row as that spending here (your
  // share of the housing, say), still linked to the money-in row there.
  target_workspace_id?: string | null;
  // Loan payment: only the interest part counts as spending.
  split_principal?: boolean | null;
  // Always put matching rows on the "Needs a look" list.
  flag_review?: boolean | null;
  note?: string | null;
};

export type CategoryAlias = { alias: string; category: string };

export type ParsedTx = {
  date: string;
  description: string;
  amount: number;
  currency: string;
  direction: "credit" | "debit";
  category?: string;
};

export type ClassifiedTx = ParsedTx & {
  tx_type: TxKind;
  matched_rule_id: string | null;
  target_workspace_id?: string | null;
  principal_amount?: number | null;
  needs_review?: boolean;
  review_reason?: string | null;
};

// Money that left for another of your workspaces: a transfer out, or spending
// here (an expense) that names the workspace it was sent to.
export function isMoveOut(t: {
  tx_type?: string | null;
  direction: string;
  target_workspace_id?: string | null;
}): boolean {
  return t.direction === "debit" && !!t.target_workspace_id && (t.tx_type === "transfer" || t.tx_type === "expense");
}

function matches(rule: Rule, tx: ParsedTx, accountType: "savings" | "credit_card" | "cash"): boolean {
  if (!rule.enabled) return false;
  if (rule.applies_to_account_type !== "all" && rule.applies_to_account_type !== accountType) return false;
  if (rule.applies_to_direction !== "all" && rule.applies_to_direction !== tx.direction) return false;
  const amt = Number(tx.amount);
  if (rule.min_amount != null && amt < Number(rule.min_amount)) return false;
  if (rule.max_amount != null && amt > Number(rule.max_amount)) return false;
  const desc = tx.description ?? "";
  if (rule.match_type === "regex") {
    try {
      return new RegExp(rule.pattern, "i").test(desc);
    } catch {
      return false;
    }
  }
  return desc.toLowerCase().includes(rule.pattern.toLowerCase());
}

// "principal 29,585.16" in a loan payment's description.
export function principalFromDescription(desc: string | null | undefined): number | null {
  const m = /principal\s*:?\s*(?:THB|฿)?\s*([\d,]+(?:\.\d+)?)/i.exec(desc ?? "");
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Map another spelling of a category to the name the budget uses. Matching
// ignores case and spaces at the ends; an exact alias wins, then a known
// category with other capitals.
export function normalizeCategory(
  category: string | null | undefined,
  aliases: CategoryAlias[] = []
): string | null {
  const c = (category ?? "").trim();
  if (!c) return null;
  const key = c.toLowerCase();
  const hit = aliases.find((a) => a.alias.trim().toLowerCase() === key);
  if (hit) return hit.category;
  const sameName = aliases.find((a) => a.category.trim().toLowerCase() === key);
  return sameName ? sameName.category : c;
}

// A card statement credit that is the bill being paid (not a refund).
const CARD_PAYMENT = /payment|thank you|ชำระ|รับชำระ|autopay|direct debit/i;

export function classify(
  txs: ParsedTx[],
  rules: Rule[],
  accountType: "savings" | "credit_card" | "cash",
  opts: { aliases?: CategoryAlias[] } = {}
): ClassifiedTx[] {
  const sorted = [...rules].sort((a, b) => a.priority - b.priority);
  const aliases = opts.aliases ?? [];
  return txs.map((tx) => {
    for (const rule of sorted) {
      if (!matches(rule, tx, accountType)) continue;
      const target = rule.target_workspace_id ?? null;
      // A rule with a target always means money moved out to that workspace:
      // a transfer, unless the rule files it as spending under a category.
      const asSpending = rule.set_tx_type === "expense" && !!rule.set_category?.trim();
      const txType: TxKind = target && tx.direction === "debit" && !asSpending ? "transfer" : rule.set_tx_type;
      let principal: number | null = null;
      let review = !!rule.flag_review;
      let reason: string | null = review ? `Rule asks for a look${rule.note ? `: ${rule.note}` : ""}` : null;
      if (rule.split_principal && tx.direction === "debit") {
        principal = principalFromDescription(tx.description);
        if (principal == null) {
          review = true;
          reason = "Loan payment: principal part not known yet";
        } else if (principal > Number(tx.amount)) {
          principal = Number(tx.amount);
        }
      }
      return {
        ...tx,
        tx_type: txType,
        category: normalizeCategory(rule.set_category ?? tx.category, aliases) ?? undefined,
        matched_rule_id: rule.id,
        target_workspace_id: isMoveOut({ tx_type: txType, direction: tx.direction, target_workspace_id: target }) ? target : null,
        principal_amount: principal,
        needs_review: review,
        review_reason: reason,
      };
    }
    // No rule matched.
    const category = normalizeCategory(tx.category, aliases) ?? undefined;
    if (tx.direction === "debit") {
      return { ...tx, category, tx_type: "expense", matched_rule_id: null, needs_review: false, review_reason: null };
    }
    if (accountType === "credit_card") {
      // Card credits are bill payments, or refunds that reduce spending.
      if (CARD_PAYMENT.test(tx.description ?? "")) {
        return { ...tx, category, tx_type: "cc_payment_received", matched_rule_id: null, needs_review: false, review_reason: null };
      }
      return {
        ...tx,
        category,
        tx_type: "reimbursement",
        matched_rule_id: null,
        needs_review: true,
        review_reason: "Card refund or credit: check which spending it reduces",
      };
    }
    // Money into a bank account with no rule: could be pay, a refund, money
    // from your other account or a sale. Not counted as income until sorted.
    return {
      ...tx,
      category,
      tx_type: "auto",
      matched_rule_id: null,
      needs_review: true,
      review_reason: "Money in with no rule: income, a refund, or money from your own account?",
    };
  });
}

// Default rules seeded based on user's KBANK + UOB CC patterns.
export const defaultRules: Omit<Rule, "id" | "enabled">[] = [
  {
    priority: 10,
    pattern: "KBANK PAYROLL",
    match_type: "contains",
    applies_to_account_type: "savings",
    applies_to_direction: "credit",
    set_tx_type: "income",
    set_category: "Salary",
  },
  {
    priority: 11,
    pattern: "Concur",
    match_type: "contains",
    applies_to_account_type: "savings",
    applies_to_direction: "credit",
    set_tx_type: "reimbursement",
    set_category: "Travel",
  },
  {
    priority: 12,
    pattern: "AGODA",
    match_type: "contains",
    applies_to_account_type: "savings",
    applies_to_direction: "credit",
    set_tx_type: "reimbursement",
    set_category: "Travel",
  },
  {
    priority: 20,
    pattern: "TIYAWONGM|TAWEESUP TIYAW",
    match_type: "regex",
    applies_to_account_type: "savings",
    applies_to_direction: "all",
    set_tx_type: "transfer",
    set_category: null,
  },
  {
    priority: 30,
    pattern: "KRUNGTHAI CARD",
    match_type: "contains",
    applies_to_account_type: "savings",
    applies_to_direction: "debit",
    set_tx_type: "cc_payment",
    set_category: "KTC card",
  },
  {
    priority: 40,
    pattern: "TRUE MONEY",
    match_type: "contains",
    applies_to_account_type: "savings",
    applies_to_direction: "debit",
    set_tx_type: "expense",
    set_category: "Bills",
  },
  {
    priority: 50,
    pattern: "SMART BAY|REGISTRAR",
    match_type: "regex",
    applies_to_account_type: "savings",
    applies_to_direction: "credit",
    set_tx_type: "income",
    set_category: "Interest/Dividend",
  },
  {
    priority: 60,
    // Friend transfers in (split-bill reimbursements). Catch any "From X#### MR./MS./MRS./MASTER ..."
    // that reaches our generic friend pattern.
    pattern: "^From [A-Z0-9]+ M[RS]?S?\\.?",
    match_type: "regex",
    applies_to_account_type: "savings",
    applies_to_direction: "credit",
    set_tx_type: "reimbursement",
    set_category: "Dining",
  },
  {
    priority: 100,
    pattern: "PAYMENT THANK YOU",
    match_type: "contains",
    applies_to_account_type: "credit_card",
    applies_to_direction: "credit",
    set_tx_type: "cc_payment_received",
    set_category: null,
  },
  {
    priority: 110,
    pattern: "NETFLIX|Disney|Spotify|APPLE\\.COM|Kindle|CLAUDE\\.AI",
    match_type: "regex",
    applies_to_account_type: "credit_card",
    applies_to_direction: "debit",
    set_tx_type: "expense",
    set_category: "Subscriptions",
  },
  {
    priority: 120,
    pattern: "AGODA",
    match_type: "contains",
    applies_to_account_type: "credit_card",
    applies_to_direction: "debit",
    set_tx_type: "expense",
    set_category: "Travel",
  },
];

// Monthly totals for one workspace.
//  income      money that funds this workspace: earned income plus money
//              moved in from your other workspaces or accounts
//  earned_income  income only (pay, interest, dividends)
//  expense     spending, net of refunds and reimbursements; loan payments
//              count only their interest part
//  moved_out   money sent to your other workspace (a transfer with a target
//              workspace); a move between your own accounts inside one
//              workspace changes nothing here
//  net         income - expense - moved_out (what this workspace kept)
//  Money in with no rule (auto) is left out of income until it is sorted,
//  and shown as unsorted_in. Investment buys and sells are left out.
export type MonthlyTotals = {
  month: string;
  income: number;
  earned_income: number;
  moved_in: number;
  moved_out: number;
  unsorted_in: number;
  debt_principal: number;
  invested: number;
  expense_by_category: Map<string, number>; // net (gross - reimbursement)
  gross_expense_by_category: Map<string, number>;
  reimbursement_by_category: Map<string, number>;
  expense: number; // net of reimbursements
  income_excl_reimb: number;
  net: number;
};

type StoredTx = {
  occurred_at: string;
  amount: number;
  direction: "credit" | "debit";
  tx_type: string;
  category: string | null;
  principal_amount?: number | null;
  target_workspace_id?: string | null;
};

export function aggregateMonthly(txs: StoredTx[]): MonthlyTotals[] {
  const byMonth = new Map<string, MonthlyTotals>();
  for (const t of txs) {
    const month = String(t.occurred_at).slice(0, 7);
    let row = byMonth.get(month);
    if (!row) {
      row = {
        month,
        income: 0,
        earned_income: 0,
        moved_in: 0,
        moved_out: 0,
        unsorted_in: 0,
        debt_principal: 0,
        invested: 0,
        expense_by_category: new Map(),
        gross_expense_by_category: new Map(),
        reimbursement_by_category: new Map(),
        expense: 0,
        income_excl_reimb: 0,
        net: 0,
      };
      byMonth.set(month, row);
    }
    const r = row;
    const amt = Number(t.amount);
    const cat = t.category || "Uncategorized";
    const spend = (v: number) => {
      r.gross_expense_by_category.set(cat, (r.gross_expense_by_category.get(cat) ?? 0) + v);
      r.expense_by_category.set(cat, (r.expense_by_category.get(cat) ?? 0) + v);
    };
    switch (t.tx_type) {
      case "income":
        r.income += amt;
        r.earned_income += amt;
        r.income_excl_reimb += amt;
        break;
      case "transfer_in":
        // Money from your other workspace or account: funds this workspace,
        // but it isn't earned, so the combined view doesn't count it twice.
        r.income += amt;
        r.moved_in += amt;
        r.income_excl_reimb += amt;
        break;
      case "transfer":
        // Only money sent to another workspace leaves this one's books.
        if (t.target_workspace_id) r.moved_out += amt;
        break;
      case "expense": {
        const principal = Math.min(amt, Math.max(0, Number(t.principal_amount ?? 0)));
        r.debt_principal += principal;
        if (amt - principal > 0) spend(amt - principal);
        break;
      }
      case "reimbursement":
        r.reimbursement_by_category.set(cat, (r.reimbursement_by_category.get(cat) ?? 0) + amt);
        r.expense_by_category.set(cat, (r.expense_by_category.get(cat) ?? 0) - amt);
        break;
      case "asset_buy":
        r.invested += amt;
        break;
      case "asset_sell":
        r.invested -= amt;
        break;
      case "cc_payment":
      case "cc_payment_received":
        // Paying the card bill moves money; the card purchases are the spending.
        break;
      default:
        // auto: spending counts by direction; money in waits to be sorted.
        if (t.direction === "credit") r.unsorted_in += amt;
        else spend(amt);
    }
  }
  for (const row of byMonth.values()) {
    row.expense = Array.from(row.expense_by_category.values()).reduce((s, v) => s + v, 0);
    row.net = row.income - row.expense - row.moved_out;
  }
  return Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month));
}
