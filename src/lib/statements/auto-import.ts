// Auto-import: after the daily Gmail job unlocks a bank or card statement,
// parse it with the same Claude prompt the Upload page uses, apply the
// user's tx_rules, route it to the right workspace/account, skip rows that
// are already in the tracker, and insert the rest.
//
// Routing (no schema changes, driven by the user's accounts table):
//  1. An account whose last4 matches the statement's card/account number.
//  2. KTC "Precious" cards go to the Marriage workspace (Non's rule:
//     "Ktc precious is marriage / Other are my personal").
//  3. Exactly one account whose name matches the bank (e.g. "CIMB", "KTC").
//  Otherwise the statement is left for review and nothing is inserted.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isMoveOut, classify, type Rule } from "@/lib/tx-rules";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import {
  parseStatementWithClaude,
  textPrompt,
  userRulesBlock,
  type ParsedStatement,
} from "@/lib/statements/parse";
import { DEDUPE_WINDOW_DAYS, dayNum, markDuplicates, statementPeriod, type ExistingRow } from "./dedupe";
import { findMoveOut, flagUnlinked, linkCardPayments, linkOrCreateMoveIn } from "@/lib/moves/link";
import type { CategoryAlias } from "@/lib/tx-rules";
export { DEDUPE_WINDOW_DAYS };

// Senders whose PDFs are bank or card statements (fund houses are left out:
// their confirmations are investments, not cash transactions).
const BANK_SENDERS: { re: RegExp; bank: string; nameRe: RegExp; kind?: "credit_card" | "savings" }[] = [
  { re: /ktc\.co\.th/i, bank: "KTC", nameRe: /\bKTC\b/i, kind: "credit_card" },
  { re: /kasikornbank\.com/i, bank: "KBank", nameRe: /\bK-?BANK\b|kasikorn/i, kind: "savings" },
  { re: /cimbthai\.com/i, bank: "CIMB", nameRe: /\bCIMB\b/i, kind: "savings" },
  { re: /uob\.co\.th/i, bank: "UOB", nameRe: /\bUOB\b/i },
  { re: /krungthai\.com/i, bank: "KTB", nameRe: /\bKTB\b|krungthai/i, kind: "savings" },
  { re: /scb\.co\.th/i, bank: "SCB", nameRe: /\bSCB\b/i },
  { re: /bbl\.co\.th|bangkokbank/i, bank: "BBL", nameRe: /\bBBL\b|bangkok bank/i },
  { re: /ttbbank\.com/i, bank: "ttb", nameRe: /\bttb\b/i },
];

const STATEMENT_HINT = /statement|ใบแจ้งยอด|\bSTM_/i;


export type Account = {
  id: string;
  name: string;
  type: "savings" | "credit_card" | "cash";
  last4: string | null;
  workspace_id: string;
};
export type Workspace = { id: string; name: string };

export type Route =
  | {
      ok: true;
      workspace_id: string;
      account_id: string | null;
      account_type: "savings" | "credit_card" | "cash";
      reason: string;
    }
  | { ok: false; reason: string };

export function bankFor(from: string) {
  return BANK_SENDERS.find((b) => b.re.test(from)) ?? null;
}

export function looksLikeStatement(from: string, subject: string, filename: string) {
  if (!bankFor(from)) return false;
  if (/channel_bankuse|terms|เงื่อนไข|receipt|ใบเสร็จ/i.test(`${filename} ${subject}`)) return false;
  return STATEMENT_HINT.test(`${subject} ${filename}`);
}

function digits4(s: string | null | undefined) {
  const d = (s ?? "").replace(/\D/g, "");
  return d.length >= 4 ? d.slice(-4) : null;
}

// Pick the "real" workspace when duplicates share a name: the one with accounts.
function workspaceNamed(name: string, workspaces: Workspace[], accounts: Account[]) {
  const cands = workspaces.filter((w) => w.name.toLowerCase() === name.toLowerCase());
  return (
    cands
      .map((w) => ({ w, n: accounts.filter((a) => a.workspace_id === w.id).length }))
      .sort((a, b) => b.n - a.n)[0]?.w ?? null
  );
}

export function routeStatement(input: {
  from: string;
  filename: string;
  text: string;
  accountNumberMasked?: string | null;
  workspaces: Workspace[];
  accounts: Account[];
}): Route {
  const bank = bankFor(input.from);
  if (!bank) return { ok: false, reason: "not a bank or card sender" };
  const isCard =
    bank.kind === "credit_card" || /CREDIT CARD|บัตรเครดิต/i.test(input.text.slice(0, 4000));
  const accountType = isCard ? "credit_card" : "savings";

  // 1. last4 from the file name (e.g. 430445XXXXXX9729_06122026.pdf) or the parsed account number.
  const fileDigits = input.filename.match(/X+(\d{4})/i)?.[1] ?? null;
  const last4s = [fileDigits, digits4(input.accountNumberMasked)].filter(Boolean) as string[];
  for (const l4 of last4s) {
    const acc = input.accounts.find((a) => a.last4 === l4);
    if (acc) {
      return {
        ok: true,
        workspace_id: acc.workspace_id,
        account_id: acc.id,
        account_type: acc.type,
        reason: `account ${acc.name} (····${l4})`,
      };
    }
  }

  // 2. Non's card rule: KTC Precious → Marriage.
  if (bank.bank === "KTC" && /PRECIOUS/i.test(input.text.slice(0, 4000))) {
    const marriage = workspaceNamed("Marriage", input.workspaces, input.accounts);
    if (marriage) {
      return {
        ok: true,
        workspace_id: marriage.id,
        account_id: null,
        account_type: "credit_card",
        reason: "KTC Precious card → Marriage",
      };
    }
  }

  // 3. Exactly one account named after this bank, of the right kind.
  const byName = input.accounts.filter(
    (a) => bank.nameRe.test(a.name) && (a.type === accountType || bank.kind == null)
  );
  if (byName.length === 1) {
    const acc = byName[0];
    // Only attach the account if it has no different last4 on file.
    const attach = !acc.last4 || last4s.length === 0 || last4s.includes(acc.last4);
    return {
      ok: true,
      workspace_id: acc.workspace_id,
      account_id: attach ? acc.id : null,
      account_type: acc.type,
      reason: attach ? `account ${acc.name}` : `workspace of ${acc.name} (number differs)`,
    };
  }
  return {
    ok: false,
    reason: byName.length > 1 ? `${byName.length} ${bank.bank} accounts match` : `no ${bank.bank} account`,
  };
}

// Duplicate matching lives in ./dedupe.ts (no imports, so it has tests).
export { markDuplicates, dayNum, type ExistingRow, type CandidateRow } from "./dedupe";

export type ImportResult = {
  status: "imported" | "skipped" | "review";
  reason: string;
  workspace_id?: string;
  inserted: number;
  duplicates: number;
};

export async function importStatementText(
  admin: SupabaseClient,
  userId: string,
  meta: { from: string; subject: string; filename: string },
  text: string
): Promise<ImportResult> {
  if (!looksLikeStatement(meta.from, meta.subject, meta.filename)) {
    return { status: "skipped", reason: "not a bank or card statement", inserted: 0, duplicates: 0 };
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { status: "review", reason: "ANTHROPIC_API_KEY not set", inserted: 0, duplicates: 0 };

  const { data: wsRows, error: wsError } = await admin.from("workspaces").select("id, name").eq("user_id", userId);
  if (wsError) return { status: "review", reason: `couldn't read your workspaces (${wsError.message.slice(0, 80)})`, inserted: 0, duplicates: 0 };
  const workspaces = (wsRows ?? []) as Workspace[];
  const wsIds = workspaces.map((w) => w.id);
  if (wsIds.length === 0) return { status: "review", reason: "no workspaces", inserted: 0, duplicates: 0 };
  const { data: accRows, error: accError } = await admin
    .from("accounts")
    .select("id, name, type, last4, workspace_id")
    .in("workspace_id", wsIds);
  if (accError) return { status: "review", reason: `couldn't read your accounts (${accError.message.slice(0, 80)})`, inserted: 0, duplicates: 0 };
  const accounts = (accRows ?? []) as Account[];

  // Route once before parsing (so the right workspace's AI instructions are used)…
  let route = routeStatement({ ...meta, text, workspaces, accounts });
  const wsForPrompt = route.ok ? route.workspace_id : null;
  let instructions = "";
  if (wsForPrompt) {
    const { data } = await admin
      .from("workspaces")
      .select("ai_categorization_instructions")
      .eq("id", wsForPrompt)
      .maybeSingle();
    instructions = (data?.ai_categorization_instructions as string | null) ?? "";
  }

  let parsed: ParsedStatement;
  try {
    ({ parsed } = await parseStatementWithClaude(apiKey, [
      { type: "text", text: textPrompt(text, userRulesBlock(instructions)) },
    ]));
  } catch (e) {
    return { status: "review", reason: `parse failed (${e instanceof Error ? e.message.slice(0, 80) : "?"})`, inserted: 0, duplicates: 0 };
  }
  // …and again with the parsed account number, which can be more exact.
  route = routeStatement({
    ...meta,
    text,
    accountNumberMasked: parsed.account_number_masked ?? null,
    workspaces,
    accounts,
  });
  if (!route.ok) return { status: "review", reason: route.reason, inserted: 0, duplicates: 0 };
  const txs = (parsed.transactions ?? []).filter(
    (t) => t && t.date && Number(t.amount) > 0 && (t.direction === "credit" || t.direction === "debit")
  );
  if (txs.length === 0) {
    return { status: "skipped", reason: "no transactions in statement", workspace_id: route.workspace_id, inserted: 0, duplicates: 0 };
  }

  const { data: ruleRows, error: ruleError } = await admin
    .from("tx_rules")
    .select("*")
    // Only the target workspace's rules, as on the Upload page.
    .eq("workspace_id", route.workspace_id)
    .order("priority");
  const { data: aliasRows, error: aliasError } = await admin
    .from("category_aliases")
    .select("alias, category")
    .eq("workspace_id", route.workspace_id);
  // Without the rules, a whole statement would be saved unsorted. The next run tries again.
  const unread = ruleError ?? aliasError;
  if (unread) return { status: "review", reason: `couldn't read your sorting rules (${unread.message.slice(0, 80)})`, inserted: 0, duplicates: 0 };
  const classified = classify(txs, (ruleRows ?? []) as Rule[], route.account_type, {
    aliases: (aliasRows ?? []) as CategoryAlias[],
  });

  // Duplicate check against every row of the target workspace around these dates.
  const days = txs.map((t) => dayNum(t.date));
  const fromDate = new Date((Math.min(...days) - DEDUPE_WINDOW_DAYS) * 86_400_000).toISOString().slice(0, 10);
  const toDate = new Date((Math.max(...days) + DEDUPE_WINDOW_DAYS) * 86_400_000).toISOString().slice(0, 10);
  const existing = await fetchAllRows<ExistingRow>((f, t) =>
    admin
      .from("transactions")
      .select("occurred_at, amount, direction, tx_type")
      .eq("workspace_id", route.workspace_id)
      .gte("occurred_at", fromDate)
      .lte("occurred_at", toDate)
      .order("occurred_at")
      .order("id")
      .range(f, t)
  );
  // The near-date match only uses stored rows dated inside this statement's
  // own period (rows this statement should contain, perhaps under another
  // date). Rows from before or after it belong to other statements, so a
  // same-amount purchase a few days earlier isn't taken for this one.
  const period = statementPeriod(parsed.statement_period, txs.map((t) => t.date));
  const dup = markDuplicates(
    classified.map((t) => ({ occurred_at: t.date, amount: Number(t.amount), direction: t.direction, tx_type: t.tx_type })),
    existing,
    DEDUPE_WINDOW_DAYS,
    period,
    route.account_type === "savings"
  );

  classified.forEach((t, i) => {
    if (dup[i]) console.log(`auto-import: skipped row already recorded: ${t.date} ${t.direction} ${t.amount} (${meta.filename})`);
  });

  const sameWsAccounts = accounts.filter((a) => a.workspace_id === route.workspace_id);
  const kept = classified.filter((_, i) => !dup[i]);

  // Money in that matches a transfer out already recorded in one of your
  // workspaces (pointing here) is that move, not income.
  const taken = new Set<string>();
  const moveOutFor: (string | null)[] = [];
  for (const t of kept) {
    let hit: string | null = null;
    if (t.direction === "credit" && (t.tx_type === "auto" || t.tx_type === "income")) {
      hit = await findMoveOut(admin, route.workspace_id, { occurred_at: t.date, amount: Number(t.amount) }, wsIds, taken);
      if (hit) taken.add(hit);
    }
    moveOutFor.push(hit);
  }

  const rows = kept.map((t, i) => {
    const card = (t as { card_last4?: string }).card_last4;
    const cardAcc = card ? sameWsAccounts.find((a) => a.last4 === card) : undefined;
    // Older rules name the other workspace in the category ("To Marriage").
    const byCategory =
      t.tx_type === "transfer" && t.direction === "debit"
        ? /^to (marriage|personal)$/i.exec((t.category ?? "").trim())
        : null;
    const target =
      t.target_workspace_id ??
      (byCategory ? workspaceNamed(byCategory[1], workspaces, accounts)?.id ?? null : null);
    return {
      workspace_id: route.workspace_id,
      occurred_at: t.date,
      description: t.description,
      amount: Number(t.amount),
      currency: t.currency || parsed.currency || "THB",
      direction: t.direction,
      category: t.category ?? null,
      tx_type: moveOutFor[i] ? "transfer_in" : t.tx_type,
      account_id: cardAcc?.id ?? route.account_id,
      target_workspace_id: target && target !== route.workspace_id ? target : null,
      linked_tx_id: moveOutFor[i],
      principal_amount: t.principal_amount ?? null,
      needs_review: moveOutFor[i] ? false : !!t.needs_review,
      review_reason: moveOutFor[i] ? null : t.review_reason ?? null,
    };
  });
  const duplicates = dup.filter(Boolean).length;
  if (rows.length > 0) {
    const { data: inserted, error } = await admin.from("transactions").insert(rows).select("id");
    if (error) return { status: "review", reason: `insert failed (${error.message.slice(0, 80)})`, workspace_id: route.workspace_id, inserted: 0, duplicates };
    const ids = ((inserted ?? []) as { id: string }[]).map((r) => r.id);
    for (let i = 0; i < rows.length; i++) {
      const id = ids[i];
      if (!id) continue;
      const r = rows[i];
      if (r.linked_tx_id) {
        await admin.from("transactions").update({ linked_tx_id: id }).eq("id", r.linked_tx_id);
      } else if (r.target_workspace_id && isMoveOut(r)) {
        const linked = await linkOrCreateMoveIn(
          admin,
          {
            id,
            workspace_id: r.workspace_id,
            occurred_at: r.occurred_at,
            description: r.description,
            amount: r.amount,
            currency: r.currency,
            // Spending here is not spending there: the money-in row is a move.
            category: r.tx_type === "expense" ? "Transfer" : r.category,
            account_id: r.account_id,
          },
          r.target_workspace_id
        );
        if (linked === "failed") await flagUnlinked(admin, id);
      }
    }
    await linkCardPayments(admin, ids);
  }
  return { status: "imported", reason: route.reason, workspace_id: route.workspace_id, inserted: rows.length, duplicates };
}
