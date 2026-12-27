import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { FirstRows } from "@/components/first-rows";
import { AppShell } from "@/components/app-shell";
import { summarizePeople, type PersonTx } from "@/lib/people";

const TOP = 50;

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

const count = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

const day = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // January opens on the year just finished; either year is a click away.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const thisYear = Number(today.slice(0, 4));
  const years = [thisYear, thisYear - 1];
  const asked = Number((await searchParams).year);
  const year = years.includes(asked) ? asked : today.slice(5, 7) === "01" ? thisYear - 1 : thisYear;

  const rows = await fetchAllRows<PersonTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, occurred_at, description, amount, direction")
      .in("tx_type", ["expense", "reimbursement"])
      .is("target_workspace_id", null)
      .gte("occurred_at", `${year}-01-01`)
      .lte("occurred_at", `${year}-12-31`)
      .order("occurred_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  // Transfers to an account of your own aren't to a person.
  const ownName = /^[a-z]+/i.exec(user.email ?? "")?.[0] ?? null;
  const s = summarizePeople(rows, ownName);
  const shown = s.people.slice(0, TOP);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">People {year}</h1>
        <nav aria-label="Year" className="flex gap-2 mt-4">
          {years.map((y) => (
            <Link
              key={y}
              href={`/people?year=${y}`}
              aria-current={y === year ? "page" : undefined}
              className={
                "px-3 py-1 text-xs rounded-md border transition-colors " +
                (y === year ? "bg-ink text-paper" : "text-ink-subtle hover:text-ink")
              }
            >
              {y}
            </Link>
          ))}
        </nav>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          Bank transfers filed as spending or money back, by person. A difference isn&apos;t a debt:
          some of what you sent was your own share, and cash or card payments aren&apos;t here.
          Someone whose name is written in Thai and in English may appear twice.{" "}
          <Link href="/review" className="underline hover:text-ink">
            See Monthly review
          </Link>
        </p>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard
            label="You sent"
            value={full(s.paid)}
            unit="THB"
            sub={`To ${count(s.people.filter((p) => p.paid > 0).length)}`}
          />
          <StatCard
            label="They sent back"
            value={full(s.received)}
            unit="THB"
            sub={`From ${count(s.people.filter((p) => p.received > 0).length)}`}
          />
          <StatCard
            label={s.paid >= s.received ? "Sent more than came back" : "More came back than sent"}
            value={full(Math.abs(s.paid - s.received))}
            unit="THB"
            sub="Across everyone"
          />
        </section>

        <h2 className="display text-xl mb-3">
          {s.people.length > TOP ? `Top ${TOP} of ${s.people.length} people` : "Everyone"}
        </h2>
        <Table
          head={["Person", "You sent (THB)", "Sent back (THB)", "Difference", "Transfers", "Last"]}
          numeric={[1, 2, 3, 4]}
          empty={`No transfers to or from people in ${year}.`}
          rows={shown.map((p) => ({
            key: p.key,
            cells: [
              p.name,
              full(p.paid),
              full(p.received),
              full(p.received - p.paid),
              String(p.times),
              day(p.last),
            ],
          }))}
        />
        <p className="text-xs text-ink-subtle mt-2">
          Difference is what they sent back less what you sent.
        </p>
      </main>
    </AppShell>
  );
}

function StatCard({
  label,
  value,
  unit,
  sub,
}: {
  label: string;
  value: string;
  unit?: string;
  sub: string;
}) {
  return (
    <div className="card-surface rounded-2xl p-5">
      <p className="text-xs text-ink-subtle">{label}</p>
      <p className="metric text-2xl mt-3 whitespace-nowrap">
        {value} {unit && <span className="text-xs text-ink-subtle">{unit}</span>}
      </p>
      <p className="text-xs text-ink-subtle mt-3">{sub}</p>
    </div>
  );
}

function Table({
  head,
  numeric,
  rows,
  empty,
}: {
  head: string[];
  numeric: number[];
  rows: { key: string; cells: string[] }[];
  empty: string;
}) {
  const align = (i: number) => (numeric.includes(i) ? "text-right" : "text-left");
  return (
    <FirstRows kind="table" total={rows.length}>
    <div className="card-surface rounded-2xl overflow-x-auto">
      <table className="w-full text-sm whitespace-nowrap">
        <thead>
          <tr className="border-b text-xs text-ink-subtle">
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-3 font-medium ${align(i)}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={head.length} className="px-3 py-6 text-ink-subtle">
                {empty}
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.key} className="border-b last:border-b-0">
              {r.cells.map((c, i) => (
                <td
                  key={i}
                  className={`px-3 py-3 ${align(i)} ${
                    numeric.includes(i) && c.startsWith("-") ? "text-oxblood-bright" : ""
                  }`}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </FirstRows>
  );
}
