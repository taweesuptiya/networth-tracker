import Link from "next/link";
import { lateMonths, monthsBefore } from "@/lib/late-month";
import { loadSpendingDays } from "@/lib/late-month-load";
import { createClient } from "@/lib/supabase/server";

// Says when the newest full month is probably not all saved yet. Without a
// workspace it checks them all. `year` hides it on pages showing another year.
// `then` replaces the ending on a page that can leave the month out.
export async function LateMonthNote({
  today,
  workspaceId,
  year,
  then,
}: {
  today: string;
  workspaceId?: string;
  year?: number;
  then?: { text: string; href: string; label: string };
}) {
  if (year != null && monthsBefore(today, 1).slice(0, 4) !== String(year)) return null;
  const supabase = await createClient();
  const workspaceRes = await supabase.from("workspaces").select("id, name").order("name");
  const names = new Map(((workspaceRes.data ?? []) as { id: string; name: string }[]).map((w) => [w.id, w.name]));
  const ids = workspaceId ? [workspaceId] : [...names.keys()];
  // The page itself reports a failed read.
  const rows = await loadSpendingDays(supabase, ids, today).catch(() => []);
  const late = lateMonths(rows, today);
  if (late.length === 0) return null;
  const month = new Date(`${late[0].month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  return (
    <p className="card-surface rounded-2xl p-4 mb-6 text-sm">
      {`${month} is probably not all saved yet: ${late
        .map((l) => `${names.get(l.workspaceId) ?? "This workspace"} has ${l.saved} payments, and usually about ${l.usual}`)
        .join("; ")}. ${then?.text ?? "Until its statements are in, spending here looks lower than it was."} `}
      {then && (
        <>
          <Link href={then.href} className="underline">
            {then.label}
          </Link>{" "}
        </>
      )}
      <Link href="/coverage" className="underline">
        See what is missing
      </Link>
    </p>
  );
}
