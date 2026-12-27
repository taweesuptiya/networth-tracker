import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BriefLines, type Row } from "@/components/brief-lines";
import { LateMonthNote } from "@/components/late-month-note";
import { TodoList, TodoListLoading } from "@/components/todo-list";
import { byNeed } from "@/lib/brief";
import { loadLines } from "@/lib/brief-load";
import { PAGE_GROUPS, type PageGroup } from "@/lib/pages";
import { createClient } from "@/lib/supabase/server";

// Used often enough to stay at the top of Records.
const EVERYDAY = [
  { href: "/statements", label: "Upload a statement" },
  { href: "/transactions", label: "Find a transaction" },
];

// Their answers lean on a full month of spending.
const NEEDS_FULL_MONTH = ["/money", "/ahead"];

// One of the four main pages: the answer to every question in its group, what
// needs doing first, then the tools that have nothing to report by themselves.
export async function MainPage({ href }: { href: string }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const group = PAGE_GROUPS.find((g) => g.href === href)!;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">{group.name}</h1>
        {href === "/records" && (
          <nav aria-label="Everyday tools" className="flex flex-wrap gap-2 mt-4">
            {EVERYDAY.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 hover:text-ink whitespace-nowrap"
              >
                {t.label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-5xl w-full mx-auto">
        {href === "/records" && (
          <Suspense fallback={<TodoListLoading />}>
            <TodoList />
          </Suspense>
        )}
        {NEEDS_FULL_MONTH.includes(href) && (
          <Suspense>
            <LateMonthNote today={new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date())} />
          </Suspense>
        )}
        <Suspense fallback={<p className="text-sm text-ink-subtle">Working out the answers…</p>}>
          <Answers group={group} />
        </Suspense>
      </main>
    </AppShell>
  );
}

async function Answers({ group }: { group: PageGroup }) {
  // Without the figures, every tool is still one click away.
  const found = await loadLines(group.href === "/records").catch(() => null);
  if (found && !found.currency) redirect("/");
  const { lines, currency } = found ?? { lines: [], currency: "" };
  const byHref = new Map(lines.map((l) => [l.href, l]));
  const rows: Row[] = group.pages
    .filter((p) => p.href !== "/")
    .map((p) => ({ href: p.href, name: p.name, answers: p.answers, line: byHref.get(p.href) ?? null }));
  const answered = byNeed(rows.flatMap((r) => (r.line ? [{ ...r, tone: r.line.tone }] : [])));
  const tools = rows.filter((r) => !r.line);
  const act = answered.filter((r) => r.tone === "act").length;
  const watch = answered.filter((r) => r.tone === "watch").length;

  return (
    <>
      <p className="text-sm text-ink-subtle mb-4">
        {!found ? "Couldn't work out the figures. Refresh to try again." : act + watch === 0 ? "Nothing here needs you." : [act > 0 && `${act} to do`, watch > 0 && `${watch} to watch`].filter(Boolean).join(", ") + "."}{" "}
        {found && "Figures cover both workspaces unless a line names one."}
      </p>
      {answered.length > 0 && <BriefLines rows={answered} currency={currency} />}
      {tools.length > 0 && (
        <>
          <h2 className="display text-xl mt-8 mb-3">Tools</h2>
          <BriefLines rows={tools} currency={currency} />
        </>
      )}
    </>
  );
}
