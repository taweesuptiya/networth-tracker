-- Rules v2: rules that handle money moved between your own accounts, loan
-- payments, refunds and category names, so every import records them the
-- same way. Only adds columns, a type value and a table; no row is changed.

-- 1. Transactions: loan principal, and a "needs a look" flag.
alter table public.transactions add column if not exists principal_amount numeric;
alter table public.transactions add column if not exists needs_review boolean not null default false;
alter table public.transactions add column if not exists review_reason text;
create index if not exists tx_needs_review_idx on public.transactions(workspace_id) where needs_review;

-- asset_sell: money in from selling an investment (not income).
alter table public.transactions drop constraint if exists transactions_tx_type_check;
alter table public.transactions add constraint transactions_tx_type_check
  check (tx_type in (
    'auto','income','expense','transfer','transfer_in',
    'cc_payment','cc_payment_received','reimbursement','asset_buy','asset_sell'
  ));

-- 2. Rules: amount range, money moved to another workspace, loan split,
--    "always ask me" flag, and every type the app records.
alter table public.tx_rules add column if not exists min_amount numeric;
alter table public.tx_rules add column if not exists max_amount numeric;
alter table public.tx_rules add column if not exists target_workspace_id uuid references public.workspaces(id) on delete set null;
alter table public.tx_rules add column if not exists split_principal boolean not null default false;
alter table public.tx_rules add column if not exists flag_review boolean not null default false;
alter table public.tx_rules add column if not exists note text;
alter table public.tx_rules drop constraint if exists tx_rules_set_tx_type_check;
alter table public.tx_rules add constraint tx_rules_set_tx_type_check
  check (set_tx_type in (
    'auto','income','expense','transfer','transfer_in',
    'cc_payment','cc_payment_received','reimbursement','asset_buy','asset_sell'
  ));

-- 3. Category names: map other spellings to the name your budget uses.
create table if not exists public.category_aliases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  alias text not null,
  category text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists category_aliases_ws_alias_idx
  on public.category_aliases(workspace_id, lower(alias));
alter table public.category_aliases enable row level security;
drop policy if exists "alias ws scope select" on public.category_aliases;
drop policy if exists "alias ws scope write" on public.category_aliases;
create policy "alias ws scope select" on public.category_aliases
  for select using (public.owns_workspace(workspace_id));
create policy "alias ws scope write" on public.category_aliases
  for all using (public.owns_workspace(workspace_id))
  with check (public.owns_workspace(workspace_id));
