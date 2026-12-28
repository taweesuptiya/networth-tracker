import Link from "next/link";
import { byNeed, type Line } from "@/lib/brief";
import { loadLines } from "@/lib/brief-load";
import { PAGE_GROUPS } from "@/lib/pages";

// Always on the dashboard. Anything else shows up here once it needs doing,
// unless "What to fix next", just above, already asks for it. With no goals
// saved, the Goals card further down says so.
const KEY = [
  "/why-changed", "/debt", "/reach", "/bills",
  "/income", "/spending", "/household", "/subscriptions",
  "/cash-ahead", "/savings", "/budget", "/goals", "/what-if",
];

const ASKED_ABOVE = ["/bills", "/owed", "/balances", "/income", "/cash-ahead"];
const asks = (l: Line) => l.tone === "act" && !ASKED_ABOVE.includes(l.href);

const money = (l: Line) => {
  const text = Math.abs(l.value!).toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "0" ? "0" : `${l.value! < 0 ? "-" : l.signed ? "+" : ""}${text}`;
};

// A failed read says so, and leaves the rest of the dashboard working.
export async function AtAGlance() {
  let found: Awaited<ReturnType<typeof loadLines>>;
  try {
    found = await loadLines(false);
  } catch {
    return (
      <p className="card-surface rounded-2xl p-5 mb-6 text-sm text-ink-subtle">
        Couldn&apos;t work out the summary. Refresh to try again.
      </p>
    );
  }
  const byHref = new Map(found.lines.map((l) => [l.href, l]));
  return (
    <section aria-label="At a glance" className="mb-6">
      <p className="text-xs text-ink-subtle mb-3">
        {found.workspaces.length > 1 ? `${found.workspaces.join(" and ")} together, unless a line names one.` : ""}
      </p>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {PAGE_GROUPS.filter((g) => g.href !== "/records").map((g) => {
        const rows = byNeed(
          g.pages.flatMap((p) => {
            const l = byHref.get(p.href);
            return l && !(l.href === "/goals" && l.value == null) && (KEY.includes(p.href) || asks(l)) ? [{ ...l, name: p.name }] : [];
          })
        );
        return (
          <div key={g.href} className="card-surface rounded-2xl p-5">
            <div className="flex items-baseline justify-between gap-3 mb-2">
              <h2 className="display italic text-xl leading-none">{g.name}</h2>
              <Link href={g.href} className="text-xs underline text-ink-subtle hover:text-ink">
                See all
              </Link>
            </div>
            <ul>
              {rows.map((l) => (
                <li key={l.href} className="border-t first:border-t-0">
                  <Link href={l.href} className="block py-3 group">
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-medium group-hover:underline">{l.name}</span>
                      {l.value != null && (
                        <span className={"font-mono whitespace-nowrap " + (l.value < 0 ? "text-oxblood-bright" : "")}>{money(l)}</span>
                      )}
                    </span>
                    <span className="block text-xs text-ink-subtle mt-1">
                      {asks(l) && <span className="text-oxblood-bright">{l.action ?? "Do this"}. </span>}
                      {l.say}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      </div>
    </section>
  );
}
