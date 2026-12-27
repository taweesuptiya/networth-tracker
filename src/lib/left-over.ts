// Statements that were unlocked from Gmail but whose transactions never got a
// result. The daily run only looks back a few days, so nothing retries them.
// Pure functions with no imports.

export type ImportFile = { status: string; detail: string | null; received_at: string | null };
export type FileState = "added" | "waiting" | "refused" | "locked" | "error";

export function fileState(f: ImportFile): FileState {
  if (f.status === "locked") return "locked";
  if (f.status !== "saved") return "error";
  if (f.detail?.startsWith("import:")) return "added"; // also files that turned out not to be statements
  return f.detail?.startsWith("review:") ? "refused" : "waiting";
}

export const MAX_LOOK_BACK = 365; // the most the import will search

export type LeftOver = {
  waiting: number; // unlocked, never tried
  refused: number; // tried, but couldn't be added
  oldest: string; // YYYY-MM-DD
  days: number; // how far back one run must look to reach them all
};

export function leftOver(files: ImportFile[], now: Date): LeftOver | null {
  const open = files.filter((f) => ["waiting", "refused"].includes(fileState(f)) && f.received_at);
  if (open.length === 0) return null;
  const oldest = open.map((f) => new Date(f.received_at!).getTime()).reduce((a, b) => Math.min(a, b));
  // Two days spare: Gmail counts whole days in its own time zone.
  const days = Math.ceil((now.getTime() - oldest) / 86_400_000) + 2;
  return {
    waiting: open.filter((f) => fileState(f) === "waiting").length,
    refused: open.filter((f) => fileState(f) === "refused").length,
    oldest: new Date(oldest).toISOString().slice(0, 10),
    days: Math.min(MAX_LOOK_BACK, days),
  };
}
