"use client";

import { useState, useTransition } from "react";
import { disconnectGoogle, runGmailImportNow } from "@/app/actions/gmail_import";
import { fileState, type FileState, type LeftOver } from "@/lib/left-over";

export type GoogleConnectionView = {
  id: string;
  email: string;
  last_run_at: string | null;
  last_error: string | null;
};

export type StatementImportView = {
  id: string;
  gmail_account: string;
  attachment_name: string;
  sender: string | null;
  received_at: string | null;
  status: "saved" | "locked" | "error";
  detail: string | null;
};

const STATE: Record<Exclude<FileState, "added">, { text: string; tone: string }> = {
  waiting: { text: "Unlocked, not checked yet", tone: "text-amber-600" },
  refused: { text: "Couldn't be added", tone: "text-red-500" },
  locked: { text: "No password fits", tone: "text-amber-600" },
  error: { text: "Error", tone: "text-red-500" },
};

const day = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

const NOTICE: Record<string, string> = {
  connected: "Gmail connected.",
  not_configured: "Google sign-in isn't set up yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).",
  denied: "Google sign-in was cancelled.",
  bad_state: "Sign-in expired. Please try again.",
  no_refresh_token:
    "Google didn't give long-term access. Remove the app at myaccount.google.com > Security > Third-party access, then connect again.",
  save_failed: "Couldn't save the connection. Has the 012 migration been run?",
  failed: "Google sign-in failed. Please try again.",
};

export function GmailImportPanel({
  connections,
  recent,
  open,
  notice,
}: {
  connections: GoogleConnectionView[];
  recent: StatementImportView[];
  open: LeftOver | null;
  notice: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<string | null>(null);

  function run(days: number) {
    setResult(null);
    startTransition(async () => {
      const r = await runGmailImportNow(days);
      if (r.error) setResult(r.error);
      else if (r.summary) {
        const s = r.summary;
        setResult(
          `Unlocked ${s.saved} new, still locked ${s.locked}, errors ${s.errors}, already done ${s.skipped}. ` +
            `Added ${s.imported_rows} transactions, skipped ${s.duplicate_rows} already in the tracker` +
            (s.needs_review ? `, ${s.needs_review} statement(s) need a look.` : ".") +
            (s.problems.length ? ` ${s.problems.join("; ")}` : "")
        );
      }
    });
  }

  function onDisconnect(id: string) {
    if (!confirm("Disconnect this Gmail account?")) return;
    setResult(null);
    startTransition(async () => {
      const r = await disconnectGoogle(id);
      if (r.error) setResult(`Not disconnected: ${r.error}`);
    });
  }

  return (
    <section className="mb-8 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5">
      <h2 className="text-sm font-semibold">Auto-unlock statements from Gmail</h2>
      <p className="mt-1 text-xs text-zinc-500">
        Every day at 10:00 (Bangkok) new statement PDFs from your banks are unlocked with your saved
        passwords, saved as text in the Drive folder &ldquo;Net worth statements (auto-unlocked)&rdquo; of
        the first account below, and bank/card statement rows are added to the tracker (rows already there are
        skipped).
      </p>
      {notice && NOTICE[notice] && (
        <p className="mt-3 text-xs rounded-lg bg-zinc-100 dark:bg-zinc-900 px-3 py-2">{NOTICE[notice]}</p>
      )}

      <ul className="mt-4 space-y-2 text-sm">
        {connections.length === 0 && <li className="text-zinc-500">No Gmail account connected.</li>}
        {connections.map((c, i) => (
          <li key={c.id} className="flex items-center justify-between gap-3">
            <span>
              {c.email}
              {i === 0 && <span className="ml-2 text-xs text-zinc-500">(Drive folder here)</span>}
              {c.last_error && <span className="ml-2 text-xs text-red-500">{c.last_error}</span>}
              {!c.last_error && c.last_run_at && (
                <span className="ml-2 text-xs text-zinc-500">
                  last run {new Date(c.last_run_at).toLocaleString()}
                </span>
              )}
            </span>
            <button
              onClick={() => onDisconnect(c.id)}
              disabled={pending}
              className="text-xs text-zinc-500 hover:text-red-500"
            >
              Disconnect
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap gap-2">
        <a
          href="/api/google/connect"
          className="rounded-lg bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 px-3 py-1.5 text-xs font-medium"
        >
          Connect a Gmail account
        </a>
        {connections.length > 0 && (
          <>
            <button
              onClick={() => run(3)}
              disabled={pending}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs"
            >
              {pending ? "Running…" : "Run now"}
            </button>
            <button
              onClick={() => run(90)}
              disabled={pending}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs"
            >
              Catch up last 90 days
            </button>
          </>
        )}
      </div>
      {open && connections.length > 0 && (
        <div className="mt-4 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs">
          <p className="font-medium">
            {open.waiting + open.refused === 1
              ? "1 unlocked statement was never checked against your records."
              : `${open.waiting + open.refused} unlocked statements were never checked against your records.`}
          </p>
          <p className="mt-1 text-zinc-600 dark:text-zinc-400">
            The oldest is from {day(open.oldest)}. The daily run only looks at the last few days, so it won&apos;t try
            {open.waiting + open.refused === 1 ? " it" : " them"} again. Transactions you already have are skipped, and
            missing ones are added, and files that aren&apos;t statements, such as receipts, are marked and left out.
            {open.refused > 0 && ` ${open.refused} couldn't be added last time, so you may need to upload ${open.refused === 1 ? "it" : "them"} below.`}
          </p>
          <button
            onClick={() => run(open.days)}
            disabled={pending}
            className="mt-2 rounded-lg bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
          >
            {pending ? "Checking, this can take a few minutes…" : open.waiting + open.refused === 1 ? "Check it now" : "Check them now"}
          </button>
        </div>
      )}
      {result && <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">{result}</p>}

      {recent.length > 0 && (
        <div className="mt-5">
          <h3 className="text-xs font-medium text-zinc-500 mb-2">Recent statements</h3>
          <ul className="space-y-1 text-xs">
            {recent.map((r) => (
              <li key={r.id} className="flex justify-between gap-3">
                <span className="truncate">
                  {r.received_at?.slice(0, 10)} · {r.attachment_name}
                </span>
                <FileResult file={r} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function FileResult({ file }: { file: StatementImportView }) {
  const state = fileState(file);
  if (state !== "added") return <span className={`shrink-0 ${STATE[state].tone}`}>{STATE[state].text}</span>;
  return (
    <span className="shrink-0 text-green-600">
      {file.detail!.replace(/^import:\s*/, "").replace(/\s*\(.*\)$/, "")}
    </span>
  );
}
