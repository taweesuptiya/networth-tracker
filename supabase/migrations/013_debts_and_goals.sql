-- Phase 13: debts and goals.
-- These tables were first created directly in the live database (Dec 2026).
-- This file records them so the database can be rebuilt from the repo.
-- Safe to run on the live database: every statement is "if not exists" or
-- drops and recreates a policy with the same rule.

-- 1. Debts (home loan, credit cards, personal and car loans)
create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  name text not null,
  debt_type text not null
    check (debt_type in ('home_loan','credit_card','personal_loan','car_loan','other')),
  lender text,
  account_ref text,
  interest_rate numeric,
  credit_limit numeric,
  balance numeric not null default 0,
  balance_as_of date,
  monthly_payment numeric,
  next_due_date date,
  next_due_amount numeric,
  secured_asset_id uuid references public.assets(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Balance history per debt (one row per statement date)
create table if not exists public.debt_balances (
  id uuid primary key default gen_random_uuid(),
  debt_id uuid not null references public.debts(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id),
  as_of date not null,
  balance numeric not null,
  minimum_due numeric,
  due_date date,
  source_file text,
  created_at timestamptz not null default now(),
  unique (debt_id, as_of)
);

create index if not exists debt_balances_debt_asof_idx on public.debt_balances(debt_id, as_of);

-- 3. Payments per debt, split into principal / interest / fees where known
create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  debt_id uuid not null references public.debts(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id),
  paid_on date not null,
  total_paid numeric not null,
  principal numeric,
  interest numeric,
  fees numeric not null default 0,
  balance_after numeric,
  split_source text not null check (split_source in ('bank','estimated','card')),
  transaction_id uuid references public.transactions(id) on delete set null,
  receipt_ref text,
  source_file text,
  notes text,
  created_at timestamptz not null default now(),
  unique (debt_id, paid_on, total_paid)
);

create index if not exists debt_payments_debt_paid_idx on public.debt_payments(debt_id, paid_on);

-- 4. Savings goals
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  description text,
  target_amount numeric not null,
  target_date date,
  asset_id uuid references public.assets(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Row Level Security: owner of the workspace only
alter table public.debts enable row level security;
alter table public.debt_balances enable row level security;
alter table public.debt_payments enable row level security;
alter table public.goals enable row level security;

do $$
declare t text;
begin
  for t in select unnest(array['debts','debt_balances','debt_payments']) loop
    execute format('drop policy if exists "%s ws scope select" on public.%I', t, t);
    execute format('drop policy if exists "%s ws scope write" on public.%I', t, t);
    execute format('create policy "%s ws scope select" on public.%I for select using (public.owns_workspace(workspace_id))', t, t);
    execute format('create policy "%s ws scope write" on public.%I for all using (public.owns_workspace(workspace_id)) with check (public.owns_workspace(workspace_id))', t, t);
  end loop;
end $$;

-- goals: the live policies check the workspace through workspaces' own RLS.
drop policy if exists "workspace owner access" on public.goals;
drop policy if exists "workspace owner insert" on public.goals;
drop policy if exists "workspace owner update" on public.goals;
drop policy if exists "workspace owner delete" on public.goals;
create policy "workspace owner access" on public.goals
  for all using (workspace_id in (select id from public.workspaces));
create policy "workspace owner insert" on public.goals
  for insert with check (workspace_id in (select id from public.workspaces));
create policy "workspace owner update" on public.goals
  for update using (workspace_id in (select id from public.workspaces));
create policy "workspace owner delete" on public.goals
  for delete using (workspace_id in (select id from public.workspaces));
