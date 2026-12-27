"use client";

import { useState, type ReactNode } from "react";

// Whole class names, so Tailwind finds them. `list` wraps a <ul>, `cards` a <ul>
// of tall rows, `table` a table and `items` the items themselves.
const KINDS = {
  list: { shown: 5, hide: "[&>ul>li:nth-child(n+6)]:hidden" },
  cards: { shown: 3, hide: "[&>ul>li:nth-child(n+4)]:hidden" },
  table: { shown: 10, hide: "[&_tbody>tr:nth-child(n+11)]:hidden" },
  items: { shown: 3, hide: "[&>*:nth-child(n+4)]:hidden" },
};

// Shows the first rows of a long list, and the rest on a press. The hidden rows
// stay on the page, so nothing typed or ticked in them is lost. `openAll` is
// for the moment a button is about to change every row: they must all be seen.
export function FirstRows({
  kind,
  total,
  openAll = false,
  children,
}: {
  kind: keyof typeof KINDS;
  total: number;
  openAll?: boolean;
  children: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const { shown, hide } = KINDS[kind];
  const long = total > shown;
  return (
    <>
      <div className={long && !all && !openAll ? hide : undefined}>{children}</div>
      {long && !openAll && (
        <button
          type="button"
          aria-expanded={all}
          className="mt-3 px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700"
          onClick={() => setAll(!all)}
        >
          {all ? `Show the first ${shown}` : `Show all ${total}`}
        </button>
      )}
    </>
  );
}
