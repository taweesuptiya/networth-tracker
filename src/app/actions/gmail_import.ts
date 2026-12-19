"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runStatementImport, type ImportSummary } from "@/lib/google/statement-import";

export async function runGmailImportNow(
  lookbackDays: number
): Promise<{ error: string | null; summary?: ImportSummary }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };
  const admin = createAdminClient();
  if (!admin) return { error: "SUPABASE_SERVICE_ROLE_KEY not set" };
  try {
    const summary = await runStatementImport(admin, user.id, { lookbackDays });
    revalidatePath("/statements");
    return { error: null, summary };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Import failed" };
  }
}

export async function disconnectGoogle(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("google_connections").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/statements");
  return { error: null };
}
