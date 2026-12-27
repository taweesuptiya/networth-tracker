"use client";

import { useState } from "react";

// Folded on a phone until tapped, with its answer on the closed row. Always
// open from tablet size up, where there is room. What's folded stays on the page,
// so a form keeps what was typed. `inGrid` lets the parts sit in the parent's grid.
export function PhoneFold({
  title,
  answer,
  startOpen = false,
  inGrid = false,
  children,
}: {
  title: string;
  answer?: string;
  startOpen?: boolean;
  inGrid?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  const wide = inGrid ? "md:contents" : "md:block";
  return (
    <div className={inGrid ? "md:contents" : undefined}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="md:hidden card-surface rounded-2xl px-5 py-4 w-full text-left flex items-baseline justify-between gap-3"
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium">{title}</span>
          {answer && <span className="block text-xs text-ink-subtle mt-1">{answer}</span>}
        </span>
        <span className="text-xs underline text-ink-subtle whitespace-nowrap">{open ? "Hide" : "Show"}</span>
      </button>
      <div className={`${open ? (inGrid ? "mt-6 grid gap-y-6" : "mt-3 md:mt-0") : "hidden"} ${wide}`}>{children}</div>
    </div>
  );
}
