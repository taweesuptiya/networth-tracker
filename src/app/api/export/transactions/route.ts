import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { exportFileName, transactionsToCsv, type ExportTx } from "@/lib/export-csv";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Read-only: one workspace's transactions for one year, as a CSV download.
// Runs as the signed-in user, so row-level security decides what is visible.
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response("Sign in first", { status: 401 });

  const params = new URL(request.url).searchParams;
  const ws = params.get("ws") ?? "";
  const year = params.get("year") ?? "";
  if (!UUID.test(ws) || !/^\d{4}$/.test(year)) return new Response("Choose a workspace and a year", { status: 400 });

  const [workspaceRes, accountRes] = await Promise.all([
    supabase.from("workspaces").select("id, name").eq("id", ws).maybeSingle(),
    supabase.from("accounts").select("id, name"),
  ]);
  if (workspaceRes.error || accountRes.error) return new Response("Could not load transactions", { status: 500 });
  if (!workspaceRes.data) return new Response("Workspace not found", { status: 404 });

  let rows: ExportTx[];
  try {
    rows = await fetchAllRows<ExportTx>((from, to) =>
      supabase
        .from("transactions")
        .select("occurred_at, description, amount, currency, direction, tx_type, category, account_id, principal_amount")
        .eq("workspace_id", ws)
        .gte("occurred_at", `${year}-01-01`)
        .lte("occurred_at", `${year}-12-31`)
        .order("occurred_at")
        .order("id")
        .range(from, to)
    );
  } catch {
    // Better no file than one that is quietly missing rows.
    return new Response("Could not load transactions", { status: 500 });
  }

  const names = new Map((accountRes.data ?? []).map((a) => [a.id as string, a.name as string]));
  return new Response(transactionsToCsv(rows, names), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName(workspaceRes.data.name, year)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
