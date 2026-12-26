"use client";

import { useState } from "react";

// Work costs written out, ready to paste into an expense claim.
export function ClaimList({ text }: { text: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid("Copied.");
    } catch {
      setSaid("Couldn't copy. Select the text above and copy it.");
    }
  };
  return (
    <div className="card-surface rounded-2xl p-4">
      <textarea
        readOnly
        aria-label="Costs to claim"
        value={text}
        rows={Math.min(text.split("\n").length, 10)}
        className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs"
      />
      <div className="flex items-center gap-3 mt-2">
        <button className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700" onClick={copy}>
          Copy
        </button>
        <span role="status" className="text-xs text-ink-subtle">
          {said}
        </span>
      </div>
    </div>
  );
}
