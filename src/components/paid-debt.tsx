import Link from "next/link";
import { loadRecords } from "@/lib/records-load";

// Under the headline: card debt that a saved payment looks to have settled, so
// the figure after debts is likely too low until the bill is marked paid.
export async function PaidDebt({ workspaceId }: { workspaceId: string }) {
  // The to-do list below already says when the records can't be read.
  const found = await loadRecords().catch(() => null);
  const paid = (found?.bills ?? [])
    .filter((b) => b.workspaceId === workspaceId)
    .reduce((s, b) => s + b.overstated, 0);
  if (paid < 1) return null;
  return (
    <p className="text-sm mt-1">
      <span className="font-mono">{paid.toLocaleString("en-US", { maximumFractionDigits: 0 })}</span> of that debt looks paid.{" "}
      <Link href="/bills" className="underline hover:text-ink">
        Fix it
      </Link>
    </p>
  );
}
