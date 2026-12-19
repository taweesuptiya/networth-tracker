// Server-side PDF text extraction (Node runtime), with password unlock.
// Mirrors extractText() in components/statement-uploader.tsx, which runs in the browser.
//
// Passwords are tried in memory only. Never log them or put them in an error message.

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let pdfjsPromise: Promise<PdfjsModule> | null = null;

async function loadPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      // Run pdf.js's worker code in this process (no Web Worker in Node).
      const worker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
      (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

export type PdfTextResult =
  | { ok: true; text: string; pages: number; encrypted: boolean }
  | { ok: false; reason: "locked" | "error"; message: string };

export async function extractPdfTextServer(
  bytes: Uint8Array,
  passwords: string[]
): Promise<PdfTextResult> {
  const pdfjs = await loadPdfjs();
  const candidates: (string | undefined)[] = [undefined, ...passwords];

  for (let i = 0; i < candidates.length; i++) {
    const pw = candidates[i];
    try {
      const task = pdfjs.getDocument({
        data: bytes.slice(0),
        password: pw,
        isEvalSupported: false,
        useSystemFonts: false,
        disableFontFace: true,
      });
      const doc = await task.promise;
      let out = "";
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const c = await page.getTextContent();
        out +=
          `\n--- Page ${p} ---\n` +
          c.items.map((item) => ("str" in item ? item.str : "")).join(" ") +
          "\n";
      }
      const pages = doc.numPages;
      await doc.destroy();
      return { ok: true, text: out, pages, encrypted: i > 0 };
    } catch (e) {
      const name = e && typeof e === "object" && "name" in e ? String(e.name) : "";
      if (name === "PasswordException") continue; // try the next saved password
      return { ok: false, reason: "error", message: name || "Could not read PDF" };
    }
  }
  return {
    ok: false,
    reason: "locked",
    message: `None of the ${passwords.length} saved password(s) opened this PDF`,
  };
}
