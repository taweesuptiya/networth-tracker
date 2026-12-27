"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { mainPageOf } from "@/lib/pages";

// On a tool's own page: the way back to the main page it belongs to.
export function BackToMain() {
  const main = mainPageOf(usePathname());
  const ws = useSearchParams().get("ws");
  if (!main) return null;
  return (
    <nav aria-label="Back" className="px-4 pt-4 md:px-10 md:pt-6 -mb-2 text-xs">
      <Link href={`${main.href}${ws ? `?ws=${encodeURIComponent(ws)}` : ""}`} className="underline text-ink-subtle hover:text-ink">
        Back to {main.name}
      </Link>
    </nav>
  );
}
