-- Phase 12: auto-unlock statement PDFs from Gmail.
-- A daily cron reads new statement e-mails from the Gmail accounts you connect,
-- unlocks each PDF with your saved pdf_passwords, and saves the unlocked text
-- into a Google Drive folder the app creates ("Net worth statements (auto-unlocked)").
-- Run this once in Supabase SQL Editor.

create table if not exists public.google_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  -- OAuth refresh token. Written by /api/google/callback, read only by server code.
  refresh_token text not null,
  -- Drive folder this app created in this account (only set on the first account).
  drive_folder_id text,
  last_run_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (user_id, email)
);

create index if not exists google_connections_user_idx on public.google_connections(user_id);

alter table public.google_connections enable row level security;

drop policy if exists "gc own select" on public.google_connections;
drop policy if exists "gc own insert" on public.google_connections;
drop policy if exists "gc own update" on public.google_connections;
drop policy if exists "gc own delete" on public.google_connections;

create policy "gc own select" on public.google_connections
  for select using (auth.uid() = user_id);
create policy "gc own insert" on public.google_connections
  for insert with check (auth.uid() = user_id);
create policy "gc own update" on public.google_connections
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "gc own delete" on public.google_connections
  for delete using (auth.uid() = user_id);

-- One row per PDF attachment the cron has looked at, so nothing is saved twice.
create table if not exists public.statement_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  gmail_account text not null,
  gmail_message_id text not null,
  attachment_name text not null,
  sender text,
  subject text,
  received_at timestamptz,
  -- saved: unlocked + saved to Drive; locked: no saved password opened it; error: other failure
  status text not null check (status in ('saved', 'locked', 'error')),
  drive_file_id text,
  detail text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, gmail_message_id, attachment_name)
);

create index if not exists statement_imports_user_idx on public.statement_imports(user_id, created_at desc);

alter table public.statement_imports enable row level security;

drop policy if exists "si own select" on public.statement_imports;
create policy "si own select" on public.statement_imports
  for select using (auth.uid() = user_id);
