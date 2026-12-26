"use client";

import Link from "next/link";
import { AppShell } from "@/components/app-shell";

// Shown when a page can't load, most often because the database didn't answer.
// The real message stays in the server's log; the code is how to find it there.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const code = error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <AppShell userEmail={null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">This page didn&apos;t load</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <div role="alert" className="card-surface rounded-2xl p-5 max-w-3xl text-sm space-y-3">
          <p>Your records couldn&apos;t be read just now. This is often brief, so try again in a moment.</p>
          <p>
            A page that doesn&apos;t load changes nothing you saved. If you had just pressed a button, check that it
            worked before you press it again.
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button onClick={() => retry()} className="px-3 py-1.5 rounded-lg text-sm bg-ink text-paper">
              Try again
            </button>
            <Link href="/health" className="underline">
              Check data health
            </Link>
          </div>
          {code && <p className="text-xs text-ink-subtle">{`If it keeps happening, this code finds it in the log: ${code}`}</p>}
        </div>
      </main>
    </AppShell>
  );
}
