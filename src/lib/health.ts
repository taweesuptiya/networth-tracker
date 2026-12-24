// Data health checks for the /health page. Each check says whether a part of
// the tracker's data is fresh and complete. No imports, so it has tests.

export type HealthStatus = "ok" | "warn" | "bad";

export type HealthCheck = {
  id: string;
  title: string;
  status: HealthStatus;
  summary: string;
  items: string[];
};

export type HealthAsset = {
  id: string;
  workspace_id: string;
  name: string;
  price_source: string | null;
  updated_at: string | null;
};

export type HealthAccount = { id: string; workspace_id: string; name: string };

export type HealthTx = {
  workspace_id: string;
  account_id: string | null;
  occurred_at: string;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  needs_review: boolean | null;
};

export type HealthConnection = {
  email: string | null;
  last_run_at: string | null;
  last_error: string | null;
};

export type HealthImport = { status: string; attachment_name: string | null; created_at: string };

export type HealthSnapshot = { workspace_id: string; recorded_at: string };

export type HealthInput = {
  today: string; // YYYY-MM-DD
  workspaces: { id: string; name: string }[];
  assets: HealthAsset[];
  lastPriceAt: Record<string, string>; // asset_id -> latest price_history.recorded_at
  accounts: HealthAccount[];
  transactions: HealthTx[];
  connections: HealthConnection[];
  imports: HealthImport[];
  snapshots: HealthSnapshot[];
};

// Limits, in days.
export const LIMITS = {
  priceWarn: 5, // fund NAVs lag 1-3 working days; longer means the refresh failed
  priceBad: 14,
  manualWarn: 45,
  accountWarn: 40, // statements are monthly
  importBadHours: 36, // the statement cron runs daily
  snapshotWarn: 3,
  duplicateWindow: 90,
};

const day = (iso: string) => String(iso).slice(0, 10);

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${day(fromIso)}T00:00:00Z`);
  const b = Date.parse(`${day(toIso)}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

const worst = (a: HealthStatus, b: HealthStatus): HealthStatus =>
  a === "bad" || b === "bad" ? "bad" : a === "warn" || b === "warn" ? "warn" : "ok";

// Movements that don't need a spending category.
const NO_CATEGORY_NEEDED = new Set(["transfer", "transfer_in", "cc_payment", "cc_payment_received"]);

export function checkPrices(input: HealthInput): HealthCheck {
  const priced = input.assets.filter((a) => a.price_source && a.price_source !== "manual");
  let status: HealthStatus = "ok";
  const items: string[] = [];
  for (const a of priced) {
    const last = input.lastPriceAt[a.id];
    if (!last) {
      status = worst(status, "bad");
      items.push(`${a.name}: no price saved yet`);
      continue;
    }
    const age = daysBetween(last, input.today);
    if (age > LIMITS.priceBad) status = worst(status, "bad");
    else if (age > LIMITS.priceWarn) status = worst(status, "warn");
    else continue;
    items.push(`${a.name}: last price ${day(last)} (${age} days ago)`);
  }
  const fresh = priced.length - items.length;
  return {
    id: "prices",
    title: "Fund and share prices",
    status,
    summary: `${fresh} of ${priced.length} priced holdings updated in the last ${LIMITS.priceWarn} days`,
    items,
  };
}

export function checkManualValues(input: HealthInput): HealthCheck {
  const manual = input.assets.filter((a) => !a.price_source || a.price_source === "manual");
  const ws = new Map(input.workspaces.map((w) => [w.id, w.name]));
  const items: string[] = [];
  for (const a of manual) {
    if (!a.updated_at) {
      items.push(`${a.name} (${ws.get(a.workspace_id) ?? "?"}): never updated`);
      continue;
    }
    const age = daysBetween(a.updated_at, input.today);
    if (age > LIMITS.manualWarn)
      items.push(`${a.name} (${ws.get(a.workspace_id) ?? "?"}): set ${day(a.updated_at)} (${age} days ago)`);
  }
  return {
    id: "manual",
    title: "Values you type in",
    status: items.length ? "warn" : "ok",
    summary: items.length
      ? `${items.length} of ${manual.length} not updated in ${LIMITS.manualWarn} days`
      : `All ${manual.length} updated in the last ${LIMITS.manualWarn} days`,
    items,
  };
}

export function checkStatementImport(input: HealthInput, nowIso: string): HealthCheck {
  const items: string[] = [];
  let status: HealthStatus = "ok";
  if (input.connections.length === 0) {
    return {
      id: "import",
      title: "Statement auto-import",
      status: "warn",
      summary: "No Gmail account connected",
      items: [],
    };
  }
  for (const c of input.connections) {
    const who = c.email ?? "Gmail";
    if (c.last_error) {
      status = worst(status, "bad");
      items.push(`${who}: last run failed (${c.last_error.slice(0, 120)})`);
    }
    if (!c.last_run_at) {
      status = worst(status, "warn");
      items.push(`${who}: has never run`);
      continue;
    }
    const hours = (Date.parse(nowIso) - Date.parse(c.last_run_at)) / 3_600_000;
    if (hours > LIMITS.importBadHours) {
      status = worst(status, "bad");
      items.push(`${who}: last run ${Math.round(hours)} hours ago`);
    }
  }
  const problems = input.imports.filter((i) => i.status !== "saved");
  for (const p of problems.slice(0, 5))
    items.push(`${p.attachment_name ?? "file"}: ${p.status} (${day(p.created_at)})`);
  if (problems.length) status = worst(status, "warn");
  const newest = [...input.connections]
    .map((c) => c.last_run_at)
    .filter(Boolean)
    .sort()
    .pop();
  return {
    id: "import",
    title: "Statement auto-import",
    status,
    summary: newest
      ? `Last run ${day(newest)}; ${problems.length} file(s) not saved`
      : "Not run yet",
    items,
  };
}

export function checkAccounts(input: HealthInput): HealthCheck {
  const lastByAccount = new Map<string, string>();
  for (const t of input.transactions) {
    if (!t.account_id) continue;
    const prev = lastByAccount.get(t.account_id);
    if (!prev || day(t.occurred_at) > prev) lastByAccount.set(t.account_id, day(t.occurred_at));
  }
  const ws = new Map(input.workspaces.map((w) => [w.id, w.name]));
  const items: string[] = [];
  for (const a of input.accounts) {
    const last = lastByAccount.get(a.id);
    const label = `${a.name} (${ws.get(a.workspace_id) ?? "?"})`;
    if (!last) items.push(`${label}: no transactions yet`);
    else {
      const age = daysBetween(last, input.today);
      if (age > LIMITS.accountWarn) items.push(`${label}: nothing since ${last} (${age} days)`);
    }
  }
  return {
    id: "accounts",
    title: "Accounts with recent transactions",
    status: items.length ? "warn" : "ok",
    summary: `${input.accounts.length - items.length} of ${input.accounts.length} accounts have rows in the last ${LIMITS.accountWarn} days`,
    items,
  };
}

export function checkCategories(input: HealthInput): HealthCheck {
  const ws = new Map(input.workspaces.map((w) => [w.id, w.name]));
  const missing = new Map<string, number>();
  const review = new Map<string, number>();
  for (const t of input.transactions) {
    const name = ws.get(t.workspace_id) ?? "?";
    if (!NO_CATEGORY_NEEDED.has(t.tx_type) && (!t.category || t.category.trim() === ""))
      missing.set(name, (missing.get(name) ?? 0) + 1);
    if (t.needs_review) review.set(name, (review.get(name) ?? 0) + 1);
  }
  const items = [
    ...[...missing].map(([w, n]) => `${w}: ${n} without a category`),
    ...[...review].map(([w, n]) => `${w}: ${n} flagged for review`),
  ];
  const nMissing = [...missing.values()].reduce((s, n) => s + n, 0);
  const nReview = [...review.values()].reduce((s, n) => s + n, 0);
  return {
    id: "categories",
    title: "Categories and review flags",
    status: nMissing + nReview > 0 ? "warn" : "ok",
    summary: `${nMissing} rows without a category, ${nReview} flagged for review`,
    items,
  };
}

/** Same workspace, account, day, amount and direction, within the window. */
export function findPossibleDuplicates(input: HealthInput): { key: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of input.transactions) {
    const age = daysBetween(t.occurred_at, input.today);
    if (age < 0 || age > LIMITS.duplicateWindow) continue;
    const k = [
      t.workspace_id,
      t.account_id ?? "-",
      day(t.occurred_at),
      (Math.round(Number(t.amount) * 100) / 100).toFixed(2),
      t.direction,
    ].join("|");
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, n]) => n > 1)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => (a.key < b.key ? 1 : -1));
}

export function checkDuplicates(input: HealthInput): HealthCheck {
  const ws = new Map(input.workspaces.map((w) => [w.id, w.name]));
  const dups = findPossibleDuplicates(input);
  const items = dups.slice(0, 10).map(({ key, count }) => {
    const [w, , d, amount, dir] = key.split("|");
    return `${ws.get(w) ?? "?"}: ${count} rows of ${Number(amount).toLocaleString("en-US")} ${dir} on ${d}`;
  });
  return {
    id: "duplicates",
    title: "Possible duplicates",
    status: dups.length ? "warn" : "ok",
    summary: dups.length
      ? `${dups.length} groups in the last ${LIMITS.duplicateWindow} days share a day, amount and account. Some are real repeat purchases.`
      : `None in the last ${LIMITS.duplicateWindow} days`,
    items,
  };
}

export function checkSnapshots(input: HealthInput): HealthCheck {
  const items: string[] = [];
  for (const w of input.workspaces) {
    const last = input.snapshots
      .filter((s) => s.workspace_id === w.id)
      .map((s) => day(s.recorded_at))
      .sort()
      .pop();
    if (!last) items.push(`${w.name}: no daily net worth saved yet`);
    else {
      const age = daysBetween(last, input.today);
      if (age > LIMITS.snapshotWarn) items.push(`${w.name}: last saved ${last} (${age} days)`);
    }
  }
  return {
    id: "snapshots",
    title: "Daily net worth history",
    status: items.length ? "warn" : "ok",
    summary: items.length ? `${items.length} workspace(s) behind` : "Saved for every workspace",
    items,
  };
}

export function runHealthChecks(input: HealthInput, nowIso: string): HealthCheck[] {
  return [
    checkStatementImport(input, nowIso),
    checkPrices(input),
    checkAccounts(input),
    checkCategories(input),
    checkDuplicates(input),
    checkManualValues(input),
    checkSnapshots(input),
  ];
}
