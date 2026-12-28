import { LOOK_BACK_MONTHS, MOST_LEFT_OUT, monthsBefore, type MonthTx } from "@/lib/late-month";
import type { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

// Enough spending days before this month to judge which months are late.
export const loadSpendingDays = (supabase: Awaited<ReturnType<typeof createClient>>, workspaceIds: string[], today: string) =>
  fetchAllRows<MonthTx>((from, to) =>
    supabase
      .from("transactions")
      .select("workspace_id, occurred_at")
      .in("workspace_id", workspaceIds)
      .eq("tx_type", "expense")
      .gte("occurred_at", `${monthsBefore(today, LOOK_BACK_MONTHS + MOST_LEFT_OUT)}-01`)
      .lt("occurred_at", `${today.slice(0, 7)}-01`)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
