// Daily cron (vercel.json): unlock new statement PDFs from Gmail into Drive
// for every user who connected Gmail. Authenticated via CRON_SECRET.
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runStatementImport } from "@/lib/google/statement-import";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not set" }, { status: 500 });
  }

  const { data: rows } = await admin.from("google_connections").select("user_id");
  const userIds = [...new Set((rows ?? []).map((r) => r.user_id as string))];

  const results = [];
  for (const uid of userIds) {
    try {
      const s = await runStatementImport(admin, uid, { lookbackDays: 3 });
      results.push({ saved: s.saved, locked: s.locked, errors: s.errors, skipped: s.skipped });
    } catch (e) {
      results.push({ error: e instanceof Error ? e.message : "failed" });
    }
  }
  return NextResponse.json({ users: userIds.length, results });
}
