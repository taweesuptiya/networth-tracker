// Minimal Google OAuth + Gmail + Drive REST helpers (no SDK).
// Tokens are secrets: never log them or return them to the browser.

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  // drive.file: the app can only see and create files it made itself.
  "https://www.googleapis.com/auth/drive.file",
];

export const DRIVE_FOLDER_NAME = "Net worth statements (auto-unlocked)";

export class GoogleAuthError extends Error {}

export function googleClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function redirectUriFor(origin: string) {
  return process.env.GOOGLE_REDIRECT_URI || `${origin}/api/google/callback`;
}

export function buildConsentUrl(origin: string, state: string) {
  const c = googleClient();
  if (!c) throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set");
  const p = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: redirectUriFor(origin),
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p.toString()}`;
}

export async function exchangeCode(code: string, origin: string) {
  const c = googleClient();
  if (!c) throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: c.clientId,
      client_secret: c.clientSecret,
      redirect_uri: redirectUriFor(origin),
      grant_type: "authorization_code",
    }),
  });
  const j = (await res.json()) as { access_token?: string; refresh_token?: string; error?: string };
  if (!res.ok || !j.access_token) throw new GoogleAuthError(j.error || `token exchange ${res.status}`);
  return { accessToken: j.access_token, refreshToken: j.refresh_token ?? null };
}

export async function accessTokenFromRefresh(refreshToken: string) {
  const c = googleClient();
  if (!c) throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const j = (await res.json()) as { access_token?: string; error?: string };
  if (!res.ok || !j.access_token) {
    // invalid_grant = revoked or expired; the user needs to reconnect.
    throw new GoogleAuthError(j.error || `refresh ${res.status}`);
  }
  return j.access_token;
}

async function gget<T>(token: string, url: string): Promise<T> {
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Google API ${res.status} on ${new URL(url).pathname}`);
  return (await res.json()) as T;
}

export async function gmailProfileEmail(token: string) {
  const j = await gget<{ emailAddress: string }>(
    token,
    "https://gmail.googleapis.com/gmail/v1/users/me/profile"
  );
  return j.emailAddress;
}

export async function gmailSearch(token: string, q: string, max = 100) {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const p = new URLSearchParams({ q, maxResults: "100" });
    if (pageToken) p.set("pageToken", pageToken);
    const j = await gget<{ messages?: { id: string }[]; nextPageToken?: string }>(
      token,
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?${p.toString()}`
    );
    for (const m of j.messages ?? []) ids.push(m.id);
    pageToken = j.nextPageToken;
  } while (pageToken && ids.length < max);
  return ids.slice(0, max);
}

type GmailPart = {
  filename?: string;
  mimeType?: string;
  body?: { attachmentId?: string; size?: number };
  parts?: GmailPart[];
};

export type PdfAttachment = { filename: string; attachmentId: string };
export type GmailMessageInfo = {
  id: string;
  subject: string;
  from: string;
  receivedAt: string | null;
  pdfs: PdfAttachment[];
};

export async function gmailMessage(token: string, id: string): Promise<GmailMessageInfo> {
  const j = await gget<{
    id: string;
    internalDate?: string;
    payload?: GmailPart & { headers?: { name: string; value: string }[] };
  }>(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`);
  const headers = j.payload?.headers ?? [];
  const h = (n: string) => headers.find((x) => x.name.toLowerCase() === n)?.value ?? "";
  const pdfs: PdfAttachment[] = [];
  const walk = (p?: GmailPart) => {
    if (!p) return;
    const isPdf =
      (p.filename && /\.pdf$/i.test(p.filename)) || p.mimeType === "application/pdf";
    if (isPdf && p.body?.attachmentId) {
      pdfs.push({ filename: p.filename || "statement.pdf", attachmentId: p.body.attachmentId });
    }
    for (const c of p.parts ?? []) walk(c);
  };
  walk(j.payload);
  return {
    id: j.id,
    subject: h("subject"),
    from: h("from"),
    receivedAt: j.internalDate ? new Date(Number(j.internalDate)).toISOString() : null,
    pdfs,
  };
}

export async function gmailAttachment(token: string, messageId: string, attachmentId: string) {
  const j = await gget<{ data: string }>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/attachments/${attachmentId}`
  );
  return new Uint8Array(Buffer.from(j.data, "base64url"));
}

export async function driveFindOrCreateFolder(token: string, name: string) {
  const q = `name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const found = await gget<{ files?: { id: string }[] }>(
    token,
    `https://www.googleapis.com/drive/v3/files?${new URLSearchParams({ q, fields: "files(id)" })}`
  );
  if (found.files?.[0]) return found.files[0].id;
  const res = await fetch("https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!res.ok) throw new Error(`Drive folder create ${res.status}`);
  return ((await res.json()) as { id: string }).id;
}

export async function driveUploadText(
  token: string,
  folderId: string,
  name: string,
  text: string
) {
  const boundary = `nwt${Date.now().toString(36)}`;
  const meta = JSON.stringify({ name, parents: [folderId], mimeType: "text/plain" });
  const body =
    `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
    `--${boundary}\r\ncontent-type: text/plain; charset=UTF-8\r\n\r\n${text}\r\n` +
    `--${boundary}--`;
  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (!res.ok) throw new Error(`Drive upload ${res.status}`);
  return ((await res.json()) as { id: string }).id;
}
