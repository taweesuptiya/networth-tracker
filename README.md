# Net Worth Tracker

Personal & marriage net-worth dashboard. Built with Next.js 16, Supabase, and Tailwind.

## Local setup

1. `cp .env.example .env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
2. In your Supabase project, open SQL Editor → New query → paste contents of `supabase/schema.sql` → Run.
3. `npm install`
4. `npm run dev` and open http://localhost:3000

## Deploy

- Push this repo to GitHub.
- Import into [Vercel](https://vercel.com/new). Add the same env vars in Vercel project settings.
- Vercel deploys automatically on every push to main.

## Phases

- [x] **Phase 1** — Auth, two workspaces, empty dashboard
- [ ] **Phase 2** — Manual asset CRUD + seeded data
- [ ] **Phase 3** — Auto pricing (Yahoo Finance + Thai RMF/SSF NAV)
- [ ] **Phase 4** — PDF statement ingestion via Claude API
- [ ] **Phase 5** — History charts and allocation drift

## Auto-unlock statements from Gmail

A daily cron (`/api/cron/statements`, 10:00 Bangkok) reads new statement PDFs
from the Gmail accounts you connect on the Upload page, unlocks each one with
your saved PDF passwords, and saves the unlocked text into a Drive folder the
app creates: **Net worth statements (auto-unlocked)** (in the first account you
connect). Nothing is imported into transactions automatically.

Setup (once):
1. Run `supabase/migrations/012_gmail_statement_import.sql` in the Supabase SQL editor.
2. Google Cloud console → new project → enable **Gmail API** and **Google Drive API**.
3. OAuth consent screen: External, add yourself as a test user, then **Publish app**
   (in Testing mode Google expires the sign-in after 7 days).
4. Credentials → Create OAuth client ID → Web application. Authorized redirect URI:
   `https://<your-domain>/api/google/callback`.
5. Vercel env vars: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
   `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET` (any long random string).
6. Deploy, open **Upload**, press **Connect a Gmail account** for each account,
   then **Catch up last 90 days**.
