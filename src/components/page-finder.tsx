"use client";

import Link from "next/link";
import { useState } from "react";
import { findPages, PAGE_GROUPS } from "@/lib/pages";

export function PageFinder({ wsQuery }: { wsQuery: string }) {
  const [query, setQuery] = useState("");
  const groups = findPages(PAGE_GROUPS, query);

  return (
    <div>
      <label className="text-xs text-ink-subtle block mb-6">
        Search
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Try loan, trip or tax"
          className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm block mt-1 w-full max-w-md"
        />
      </label>
      {groups.length === 0 && (
        <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">No page matches. Try one shorter word.</p>
      )}
      {groups.map((g) => (
        <section key={g.title} className="mb-8">
          <h2 className="display text-xl mb-3">{g.title}</h2>
          <ul className="grid sm:grid-cols-2 gap-3">
            {g.pages.map((p) => (
              <li key={p.href}>
                <Link href={`${p.href}${wsQuery}`} className="card-surface rounded-2xl p-4 block h-full hover:underline">
                  <span className="text-sm font-medium block">{p.name}</span>
                  <span className="text-xs text-ink-subtle block mt-1">{p.answers}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
