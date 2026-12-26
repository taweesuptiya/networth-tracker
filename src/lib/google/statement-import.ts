// Daily job: find new statement PDFs in the user's connected Gmail accounts,
// unlock them with the user's saved pdf_passwords, save the unlocked text to
// a Drive folder this app owns, and import bank/card statement rows into the
// tracker (see lib/statements/auto-import.ts: rules, routing, duplicate check).
// statement_imports.detail starting with "import:" marks a file as imported.
//
// Secrets (passwords, tokens) stay in memory. Never log them or store them in
// statement_imports.

import type { SupabaseClient } from "@supabase/supabase-js";
import { extractPdfTextServer } from "@/lib/pdf-text-server";
import { importStatementText } from "@/lib/statements/auto-import";
import {
  DRIVE_FOLDER_NAME,
  GoogleAuthError,
  accessTokenFromRefresh,
  driveFindOrCreateFolder,
  driveUploadText,
  gmailAttachment,
  gmailMessage,
  gmailSearch,
} from "@/lib/google/api";

// Senders seen in Non's mail that send statement / confirmation PDFs.
// Override with STATEMENT_GMAIL_QUERY (the newer_than window is added for you).
const DEFAULT_QUERY =
  "has:attachment filename:pdf -in:sent -from:KPLUS@kasikornbank.com " +
  "from:(ktc.co.th OR kasikornbank.com OR cimbthai.com OR uob.co.th OR krungthai.com " +
  "OR finnomena.com OR tisco.co.th OR krungsri.com OR innovestx.co.th OR eastspring.co.th " +
  "OR kkpfg.com OR scb.co.th OR bbl.co.th OR ttbbank.com)";

export type ImportSummary = {
  accounts: number;
  looked_at: number;
  saved: number;
  locked: number;
  errors: number;
  skipped: number;
  imported_rows: number;
  duplicate_rows: number;
  needs_review: number;
  problems: string[];
};

type Connection = {
  id: string;
  email: string;
  refresh_token: string;
  drive_folder_id: string | null;
};

function safeName(s: string) {
  return s.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);
}

function senderDomain(from: string) {
  const m = from.match(/@([A-Za-z0-9.-]+)/);
  return m ? m[1].toLowerCase() : "unknown";
}

export async function runStatementImport(
  admin: SupabaseClient,
  userId: string,
  opts: { lookbackDays?: number } = {}
): Promise<ImportSummary> {
  const lookback = Math.max(1, Math.min(365, opts.lookbackDays ?? 3));
  // Stop starting new imports before the 300 s function limit; the rest run next time.
  const importDeadline = Date.now() + 220_000;
  const summary: ImportSummary = {
    accounts: 0,
    looked_at: 0,
    saved: 0,
    locked: 0,
    errors: 0,
    skipped: 0,
    imported_rows: 0,
    duplicate_rows: 0,
    needs_review: 0,
    problems: [],
  };

  const { data: conns } = await admin
    .from("google_connections")
    .select("id, email, refresh_token, drive_folder_id")
    .eq("user_id", userId)
    .order("created_at");
  const connections = (conns ?? []) as Connection[];
  if (connections.length === 0) return summary;
  summary.accounts = connections.length;

  const { data: pwRows } = await admin
    .from("pdf_passwords")
    .select("password")
    .eq("user_id", userId);
  const passwords = (pwRows ?? []).map((r) => String(r.password)).filter(Boolean);

  // All unlocked files go to one Drive: the first connected account's.
  const primary = connections[0];
  let driveToken: string;
  try {
    driveToken = await accessTokenFromRefresh(primary.refresh_token);
  } catch (e) {
    const msg = e instanceof GoogleAuthError ? `reconnect needed (${e.message})` : "token error";
    await admin.from("google_connections").update({ last_error: msg }).eq("id", primary.id);
    summary.problems.push(`${primary.email}: ${msg}`);
    return summary;
  }
  let folderId = primary.drive_folder_id;
  if (!folderId) {
    folderId = await driveFindOrCreateFolder(driveToken, DRIVE_FOLDER_NAME);
    await admin.from("google_connections").update({ drive_folder_id: folderId }).eq("id", primary.id);
  }

  const query = `${process.env.STATEMENT_GMAIL_QUERY || DEFAULT_QUERY} newer_than:${lookback}d`;

  for (const conn of connections) {
    let token: string;
    try {
      token = conn.id === primary.id ? driveToken : await accessTokenFromRefresh(conn.refresh_token);
    } catch (e) {
      const msg = e instanceof GoogleAuthError ? `reconnect needed (${e.message})` : "token error";
      await admin.from("google_connections").update({ last_error: msg }).eq("id", conn.id);
      summary.problems.push(`${conn.email}: ${msg}`);
      continue;
    }

    let ids: string[] = [];
    try {
      ids = await gmailSearch(token, query, 200);
    } catch (e) {
      summary.problems.push(`${conn.email}: Gmail search failed (${e instanceof Error ? e.message : "?"})`);
      continue;
    }

    const { data: prevRows, error: prevError } = await admin
      .from("statement_imports")
      .select("gmail_message_id, attachment_name, drive_file_id, detail")
      .eq("user_id", userId)
      .eq("status", "saved")
      .in("gmail_message_id", ids.length ? ids : ["-"]);
    if (prevError) {
      // Without the list of finished files, every statement would be saved to Drive again.
      summary.problems.push(`${conn.email}: couldn't read past imports (${prevError.message})`);
      continue;
    }
    // saved + imported → skip; saved but not imported yet → import only (no second Drive file)
    const prev = new Map(
      (prevRows ?? []).map((r) => [
        `${r.gmail_message_id}|${r.attachment_name}`,
        { driveFileId: r.drive_file_id as string | null, imported: String(r.detail ?? "").startsWith("import:") },
      ])
    );

    for (const id of ids) {
      let msg;
      try {
        msg = await gmailMessage(token, id);
      } catch {
        summary.errors++;
        continue;
      }
      for (const pdf of msg.pdfs) {
        summary.looked_at++;
        const before = prev.get(`${msg.id}|${pdf.filename}`);
        if (before?.imported) {
          summary.skipped++;
          continue;
        }
        const base = {
          user_id: userId,
          gmail_account: conn.email,
          gmail_message_id: msg.id,
          attachment_name: pdf.filename,
          sender: msg.from.slice(0, 300),
          subject: msg.subject.slice(0, 300),
          received_at: msg.receivedAt,
          updated_at: new Date().toISOString(),
        };
        try {
          const bytes = await gmailAttachment(token, msg.id, pdf.attachmentId);
          const r = await extractPdfTextServer(bytes, passwords);
          if (!r.ok) {
            if (r.reason === "locked") summary.locked++;
            else summary.errors++;
            await admin.from("statement_imports").upsert(
              { ...base, status: r.reason, detail: r.message, drive_file_id: null },
              { onConflict: "user_id,gmail_message_id,attachment_name" }
            );
            continue;
          }
          let fileId = before?.driveFileId ?? null;
          if (!fileId) {
            const day = (msg.receivedAt ?? new Date().toISOString()).slice(0, 10);
            const fileName = safeName(
              `${day} ${senderDomain(msg.from)} ${pdf.filename.replace(/\.pdf$/i, "")}`
            ) + ".txt";
            const header =
              `Unlocked statement text (saved by networth-tracker)\n` +
              `Gmail account: ${conn.email}\nFrom: ${msg.from}\nSubject: ${msg.subject}\n` +
              `Received: ${msg.receivedAt ?? "?"}\nOriginal file: ${pdf.filename}\n` +
              `Pages: ${r.pages}\n` +
              `==========\n`;
            fileId = await driveUploadText(driveToken, folderId, fileName, header + r.text);
            summary.saved++;
          }
          await admin.from("statement_imports").upsert(
            { ...base, status: "saved", detail: null, drive_file_id: fileId },
            { onConflict: "user_id,gmail_message_id,attachment_name" }
          );

          // Import rows into the tracker (bank/card statements only).
          if (Date.now() > importDeadline) {
            summary.problems.push(`${pdf.filename}: import waits for the next run (time limit)`);
            continue;
          }
          let detail: string;
          try {
            const imp = await importStatementText(
              admin,
              userId,
              { from: msg.from, subject: msg.subject, filename: pdf.filename },
              r.text
            );
            if (imp.status === "review") {
              summary.needs_review++;
              summary.problems.push(`${pdf.filename}: not imported (${imp.reason})`);
              detail = `review: ${imp.reason}`;
            } else {
              summary.imported_rows += imp.inserted;
              summary.duplicate_rows += imp.duplicates;
              detail =
                imp.status === "imported"
                  ? `import: ${imp.inserted} added, ${imp.duplicates} already there (${imp.reason})`
                  : `import: skipped, ${imp.reason}`;
            }
          } catch (e) {
            summary.needs_review++;
            detail = `review: import error (${e instanceof Error ? e.message.slice(0, 100) : "?"})`;
          }
          await admin
            .from("statement_imports")
            .update({ detail: detail.slice(0, 300), updated_at: new Date().toISOString() })
            .eq("user_id", userId)
            .eq("gmail_message_id", msg.id)
            .eq("attachment_name", pdf.filename);
        } catch (e) {
          summary.errors++;
          await admin.from("statement_imports").upsert(
            {
              ...base,
              status: "error",
              detail: e instanceof Error ? e.message.slice(0, 300) : "unknown error",
              drive_file_id: null,
            },
            { onConflict: "user_id,gmail_message_id,attachment_name" }
          );
        }
      }
    }
    await admin
      .from("google_connections")
      .update({ last_run_at: new Date().toISOString(), last_error: null })
      .eq("id", conn.id);
  }

  return summary;
}
