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
import { classify, type Rule } from "@/lib/tx-rules";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import {
  parseStatementWithClaude,
  textPrompt,
  userRulesBlock,
  type ParsedStatement,
} from "@/lib/statements/parse";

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

// Same amount + direction within this many days counts as the same row
// (card statements use posting dates, alerts use transaction dates).
export const DEDUPE_WINDOW_DAYS = 6;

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

export type ExistingRow = { occurred_at: string; amount: number; direction: string; tx_type?: string | null };
export type CandidateRow = { occurred_at: string; amount: number; direction: string; tx_type?: string | null };

// Card bill payments only match their own kind (or a row filed as an ordinary
// expense), so a card purchase isn't mistaken for the bank-side payment of the
// same amount. Transfers count as ordinary rows: older imports filed many
// person-to-person transfers as transfer/transfer_in and others as expenses.
const MOVE_TYPES = new Set(["cc_payment", "cc_payment_received"]);
function kindOf(txType: string | null | undefined) {
  return txType && MOVE_TYPES.has(txType) ? txType : "normal";
}

function dayNum(d: string) {
  return Math.floor(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86_400_000);
}

// Returns a flag per candidate: true = already in the tracker (skip).
// Each existing row can only cover one candidate, so two real 65-baht
// coffees on the same day aren't both swallowed by one stored row.
export function markDuplicates(
  candidates: CandidateRow[],
  existing: ExistingRow[],
  windowDays = DEDUPE_WINDOW_DAYS
): boolean[] {
  const pool = new Map<string, number[]>();
  for (const e of existing) {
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
      const keys = kind === "normal" ? [`${base}|normal`] : [`${base}|${kind}`, `${base}|normal`];
      const d = dayNum(c.occurred_at);
      for (const key of keys) {
        const list = pool.get(key);
        if (!list || list.length === 0) continue;
        let best = -1;
        let bestGap = Infinity;
        list.forEach((ed, j) => {
          const gap = Math.abs(ed - d);
          if (gap <= pass && gap < bestGap) {
            best = j;
            bestGap = gap;
          }
        });
        if (best >= 0) {
          list.splice(best, 1);
          flags[i] = true;
          return;
        }
      }
    });
  }
  return flags;
}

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

  const { data: wsRows } = await admin.from("workspaces").select("id, name").eq("user_id", userId);
  const workspaces = (wsRows ?? []) as Workspace[];
  const wsIds = workspaces.map((w) => w.id);
  if (wsIds.length === 0) return { status: "review", reason: "no workspaces", inserted: 0, duplicates: 0 };
  const { data: accRows } = await admin
    .from("accounts")
    .select("id, name, type, last4, workspace_id")
    .in("workspace_id", wsIds);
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

  const { data: ruleRows } = await admin
    .from("tx_rules")
    .select("*")
    // Only the target workspace's rules, as on the Upload page.
    .eq("workspace_id", route.workspace_id)
    .order("priority");
  const classified = classify(txs, (ruleRows ?? []) as Rule[], route.account_type);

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
  const dup = markDuplicates(
    classified.map((t) => ({ occurred_at: t.date, amount: Number(t.amount), direction: t.direction, tx_type: t.tx_type })),
    existing
  );

  const sameWsAccounts = accounts.filter((a) => a.workspace_id === route.workspace_id);
  const rows = classified
    .filter((_, i) => !dup[i])
    .map((t) => {
      const card = (t as { card_last4?: string }).card_last4;
      const cardAcc = card ? sameWsAccounts.find((a) => a.last4 === card) : undefined;
      return {
        workspace_id: route.workspace_id,
        occurred_at: t.date,
        description: t.description,
        amount: Number(t.amount),
        currency: t.currency || parsed.currency || "THB",
        direction: t.direction,
        category: t.category ?? null,
        tx_type: t.tx_type,
        account_id: cardAcc?.id ?? route.account_id,
      };
    });
  const duplicates = dup.filter(Boolean).length;
  if (rows.length > 0) {
    const { data: inserted, error } = await admin.from("transactions").insert(rows).select("id");
    if (error) return { status: "review", reason: `insert failed (${error.message.slice(0, 80)})`, workspace_id: route.workspace_id, inserted: 0, duplicates };
    await addTransferTwins(admin, rows, (inserted ?? []) as { id: string }[], route.workspace_id, workspaces, accounts);
  }
  return { status: "imported", reason: route.reason, workspace_id: route.workspace_id, inserted: rows.length, duplicates };
}

type InsertedRow = {
  workspace_id: string;
  occurred_at: string;
  description: string;
  amount: number;
  currency: string;
  direction: "credit" | "debit";
  category: string | null;
  tx_type: string;
  account_id: string | null;
};

// Same as the Upload page: money moved to the other workspace gets a matching
// transfer_in row there, linked both ways. Only when the row's category names
// the other workspace ("To Marriage" / "To Personal"), and only when that
// workspace doesn't already hold a matching money-in row (e.g. from its own
// bank statement), so the move isn't counted twice.
async function addTransferTwins(
  admin: SupabaseClient,
  rows: InsertedRow[],
  inserted: { id: string }[],
  sourceWsId: string,
  workspaces: Workspace[],
  accounts: Account[]
) {
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    const sourceId = inserted[i]?.id;
    if (!sourceId || t.tx_type !== "transfer" || t.direction !== "debit") continue;
    const m = /^to (marriage|personal)$/i.exec((t.category ?? "").trim());
    if (!m) continue;
    const target = workspaceNamed(m[1], workspaces, accounts);
    if (!target || target.id === sourceWsId) continue;

    const d = dayNum(t.occurred_at);
    const from = new Date((d - DEDUPE_WINDOW_DAYS) * 86_400_000).toISOString().slice(0, 10);
    const to = new Date((d + DEDUPE_WINDOW_DAYS) * 86_400_000).toISOString().slice(0, 10);
    const { data: already } = await admin
      .from("transactions")
      .select("id")
      .eq("workspace_id", target.id)
      .eq("direction", "credit")
      .eq("amount", t.amount)
      .gte("occurred_at", from)
      .lte("occurred_at", to)
      .limit(1);
    if ((already ?? []).length > 0) continue;

    const { data: pair, error } = await admin
      .from("transactions")
      .insert({
        workspace_id: target.id,
        occurred_at: t.occurred_at,
        description: t.description,
        amount: t.amount,
        currency: t.currency,
        direction: "credit",
        category: t.category,
        tx_type: "transfer_in",
        account_id: t.account_id,
        linked_tx_id: sourceId,
      })
      .select("id")
      .single();
    if (error || !pair) continue;
    await admin.from("transactions").update({ linked_tx_id: pair.id }).eq("id", sourceId);
  }
}
