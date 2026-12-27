import Link from "next/link";
import type { Line, Tone } from "@/lib/brief";

export type Row = { href: string; name: string; line: Line | null; answers: string };

const TONE: Record<Tone, { word: string; className: string }> = {
  act: { word: "Do this", className: "text-oxblood-bright" },
  watch: { word: "Watch", className: "text-ink" },
  ok: { word: "Fine", className: "text-ink-subtle" },
};
const money = (n: number, signed?: boolean) => {
  const text = Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "0" ? "0" : `${n < 0 ? "-" : signed ? "+" : ""}${text}`;
};

// One row per feature: its name and answer, the figure, how it stands, and the way in.
export function BriefLines({ rows, currency }: { rows: Row[]; currency: string }) {
  return (
    <ul className="card-surface rounded-2xl px-5">
      {rows.map(({ href, name, line, answers }) => (
        <li key={href} className="border-t first:border-t-0 py-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="min-w-0 flex-1 basis-64">
            <p className="text-sm font-medium">
              {name}
              {line && line.tone !== "ok" && <span className={`font-normal ${TONE[line.tone].className}`}> · {TONE[line.tone].word}</span>}
            </p>
            <p className="text-xs text-ink-subtle mt-1">{line ? line.say : answers}</p>
          </div>
          {line?.value != null && (
            <p className={"metric text-lg whitespace-nowrap " + (line.value < 0 ? "text-oxblood-bright" : "")}>
              {money(line.value, line.signed)} <span className="text-xs text-ink-subtle">{currency}</span>
            </p>
          )}
          <Link
            href={href}
            aria-label={`${line?.action ?? "Open"}: ${name}`}
            className={
              "px-3 py-1.5 rounded-lg text-sm whitespace-nowrap " +
              (line?.action ? "bg-ink text-paper" : "border border-zinc-300 dark:border-zinc-700 hover:text-ink")
            }
          >
            {line?.action ?? "Open"}
          </Link>
        </li>
      ))}
    </ul>
  );
}
