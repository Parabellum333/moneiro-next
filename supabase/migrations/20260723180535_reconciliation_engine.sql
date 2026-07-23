-- Etapa 3C.5a — reconciliation engine and statement foundation.
-- New migration only. Money stays numeric; every RPC is SECURITY INVOKER with a
-- fixed empty search_path; sensitive writes go only through the RPCs (guard
-- triggers reject direct writes). RLS on every new table; no DELETE; no
-- SECURITY DEFINER; RLS never disabled. Nothing here converts a cross-currency
-- amount without a confirmed rate, and no raw statement file is stored.

-- ===========================================================================
-- 1. transaction_effects — the single source of truth for a transaction's
--   SIGNED effect on each account it touches (source side + transfer dest side).
--   Mirrors the account_balances CASE so there is only one formula.
-- ===========================================================================
create view public.transaction_effects with (security_invoker = on) as
select
  t.id as transaction_id, t.household_id, t.account_id, t.currency,
  (case t.type
     when 'income' then t.amount
     when 'adjustment' then t.amount
     when 'expense' then -t.amount
     when 'transfer' then -t.amount
     else 0 end)::numeric(20, 4) as effect,
  t.status, t.occurred_at, t.is_archived
from public.transactions t
union all
select
  t.id, t.household_id, t.to_account_id, t.to_currency, t.to_amount::numeric(20, 4),
  t.status, t.occurred_at, t.is_archived
from public.transactions t
where t.type = 'transfer' and t.to_account_id is not null;

revoke all on public.transaction_effects from anon, authenticated;
grant select on public.transaction_effects to authenticated;

-- ===========================================================================
-- 2. bank_statement_imports — a staged import (no raw file kept).
-- ===========================================================================
create table public.bank_statement_imports (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  format text not null check (format in ('csv', 'ofx', 'qif', 'camt', 'manual')),
  file_name text check (file_name is null or char_length(file_name) <= 255),
  file_hash text not null check (char_length(file_hash) between 8 and 128),
  period_start date,
  period_end date,
  statement_opening_balance numeric(20, 4),
  statement_closing_balance numeric(20, 4),
  status text not null default 'staging' check (status in ('staging', 'reviewed', 'committed', 'archived')),
  imported_by uuid not null references auth.users (id) on delete restrict,
  client_request_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bank_statement_imports_client_request_uk unique (client_request_id),
  constraint bank_statement_imports_id_household_uk unique (id, household_id),
  constraint bank_statement_imports_account_same_household
    foreign key (account_id, household_id) references public.accounts (id, household_id),
  constraint bank_statement_imports_period check (
    period_start is null or period_end is null or period_end >= period_start)
);
create index bank_statement_imports_household_idx on public.bank_statement_imports (household_id);
create index bank_statement_imports_account_idx on public.bank_statement_imports (account_id, household_id);
create index bank_statement_imports_hash_idx on public.bank_statement_imports (account_id, file_hash);

-- ===========================================================================
-- 3. bank_statement_lines — normalized lines (balance_delta is the Moneiro-sign
--   change, not the file's raw debit/credit assumption).
-- ===========================================================================
create table public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  import_id uuid not null references public.bank_statement_imports (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete restrict,
  external_id text check (external_id is null or char_length(external_id) <= 200),
  booking_date date not null,
  value_date date,
  description text not null check (char_length(description) between 1 and 500),
  merchant text check (merchant is null or char_length(merchant) <= 200),
  reference text check (reference is null or char_length(reference) <= 200),
  raw_amount numeric(20, 4) not null,
  balance_delta numeric(20, 4) not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  balance_after numeric(20, 4),
  fingerprint text not null check (char_length(fingerprint) between 8 and 128),
  status text not null default 'unmatched'
    check (status in ('unmatched', 'suggested', 'matched', 'created', 'ignored')),
  ignored_reason text check (ignored_reason is null or char_length(ignored_reason) <= 300),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  constraint bank_statement_lines_id_household_uk unique (id, household_id),
  constraint bank_statement_lines_import_same_household
    foreign key (import_id, household_id) references public.bank_statement_imports (id, household_id),
  constraint bank_statement_lines_account_same_household
    foreign key (account_id, household_id) references public.accounts (id, household_id),
  constraint bank_statement_lines_ignored_reason check (
    status <> 'ignored' or ignored_reason is not null)
);
-- The same line cannot be imported twice for the same account (dedup).
create unique index bank_statement_lines_dedup_uk
  on public.bank_statement_lines (account_id, fingerprint) where is_archived = false;
create index bank_statement_lines_household_idx on public.bank_statement_lines (household_id);
create index bank_statement_lines_import_idx on public.bank_statement_lines (import_id, household_id);
create index bank_statement_lines_account_idx on public.bank_statement_lines (account_id, household_id);

-- The line/import currency must equal the account currency.
create or replace function public.check_statement_account_currency()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare v_cur text;
begin
  select currency into v_cur from public.accounts where id = new.account_id;
  if v_cur is distinct from new.currency then
    raise exception 'the statement currency must match the account currency';
  end if;
  return new;
end;
$$;
revoke all on function public.check_statement_account_currency() from public, anon, authenticated;
create trigger bank_statement_imports_check_currency before insert or update on public.bank_statement_imports
  for each row execute function public.check_statement_account_currency();
create trigger bank_statement_lines_check_currency before insert or update on public.bank_statement_lines
  for each row execute function public.check_statement_account_currency();
create trigger bank_statement_imports_set_updated_at before update on public.bank_statement_imports
  for each row execute function public.set_updated_at();
create trigger bank_statement_imports_forbid_household_change before update on public.bank_statement_imports
  for each row execute function public.forbid_household_change();
create trigger bank_statement_lines_forbid_household_change before update on public.bank_statement_lines
  for each row execute function public.forbid_household_change();

-- ===========================================================================
-- 4. statement_transaction_matches — many-to-many line <-> transaction, per
--   account. proposed = a suggestion (does not touch the transaction); confirmed
--   is set only by the RPC (guard). A transfer is reconciled per account.
-- ===========================================================================
create table public.statement_transaction_matches (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  statement_line_id uuid not null references public.bank_statement_lines (id) on delete restrict,
  transaction_id uuid not null references public.transactions (id) on delete restrict,
  account_id uuid not null references public.accounts (id) on delete restrict,
  allocated_amount numeric(20, 4) not null check (allocated_amount >= 0),
  status text not null default 'proposed' check (status in ('proposed', 'confirmed', 'archived')),
  confidence numeric(6, 4) check (confidence is null or (confidence >= 0 and confidence <= 1)),
  reasons text[] not null default '{}',
  confirmed_by uuid references auth.users (id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint statement_matches_pair_uk unique (statement_line_id, transaction_id, account_id),
  constraint statement_matches_line_same_household
    foreign key (statement_line_id, household_id) references public.bank_statement_lines (id, household_id),
  constraint statement_matches_txn_same_household
    foreign key (transaction_id, household_id) references public.transactions (id, household_id),
  constraint statement_matches_account_same_household
    foreign key (account_id, household_id) references public.accounts (id, household_id)
);
create index statement_matches_household_idx on public.statement_transaction_matches (household_id);
create index statement_matches_line_idx on public.statement_transaction_matches (statement_line_id, household_id);
create index statement_matches_txn_idx on public.statement_transaction_matches (transaction_id, household_id);
create index statement_matches_account_idx on public.statement_transaction_matches (account_id, household_id);

-- Guard: status='confirmed' only from a reconciliation RPC (marker set).
create or replace function public.guard_recon_rpc_only()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_setting('app.recon_ctx', true) is distinct from 'on' then
    raise exception 'this change is only allowed through the reconciliation RPCs';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_recon_rpc_only() from public, anon, authenticated;

create or replace function public.guard_match_confirm()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.status = 'confirmed' and current_setting('app.recon_ctx', true) is distinct from 'on' then
    raise exception 'a match is confirmed only through the reconciliation RPCs';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_match_confirm() from public, anon, authenticated;
create trigger statement_matches_confirm_guard before insert or update on public.statement_transaction_matches
  for each row execute function public.guard_match_confirm();

-- ===========================================================================
-- 5. account_reconciliations + reconciliation_items.
-- ===========================================================================
create table public.account_reconciliations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  period_start date,
  period_end date,
  statement_opening_balance numeric(20, 4) not null,
  statement_closing_balance numeric(20, 4) not null,
  calculated_closing_balance numeric(20, 4),
  difference numeric(20, 4),
  status text not null default 'draft' check (status in ('draft', 'completed', 'reopened', 'archived')),
  import_id uuid references public.bank_statement_imports (id) on delete set null,
  completed_by uuid references auth.users (id) on delete set null,
  completed_at timestamptz,
  reopened_by uuid references auth.users (id) on delete set null,
  reopened_at timestamptz,
  client_request_id uuid not null,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint account_reconciliations_client_request_uk unique (client_request_id),
  constraint account_reconciliations_id_household_uk unique (id, household_id),
  constraint account_reconciliations_account_same_household
    foreign key (account_id, household_id) references public.accounts (id, household_id)
);
create index account_reconciliations_household_idx on public.account_reconciliations (household_id);
create index account_reconciliations_account_idx on public.account_reconciliations (account_id, household_id);

create table public.reconciliation_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  reconciliation_id uuid not null references public.account_reconciliations (id) on delete cascade,
  transaction_id uuid not null references public.transactions (id) on delete restrict,
  account_id uuid not null references public.accounts (id) on delete restrict,
  effect_amount numeric(20, 4) not null,
  statement_line_id uuid references public.bank_statement_lines (id) on delete set null,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  constraint reconciliation_items_recon_same_household
    foreign key (reconciliation_id, household_id) references public.account_reconciliations (id, household_id),
  constraint reconciliation_items_txn_same_household
    foreign key (transaction_id, household_id) references public.transactions (id, household_id)
);
-- Active items are unique per (reconciliation, transaction, account). Reopening
-- archives them (no physical delete), so a re-completion inserts fresh ones.
create unique index reconciliation_items_active_uk
  on public.reconciliation_items (reconciliation_id, transaction_id, account_id) where is_archived = false;
create index reconciliation_items_household_idx on public.reconciliation_items (household_id);
create index reconciliation_items_recon_idx on public.reconciliation_items (reconciliation_id, household_id);
create index reconciliation_items_txn_idx on public.reconciliation_items (transaction_id, account_id) where is_archived = false;

create trigger account_reconciliations_set_updated_at before update on public.account_reconciliations
  for each row execute function public.set_updated_at();
create trigger account_reconciliations_forbid_household_change before update on public.account_reconciliations
  for each row execute function public.forbid_household_change();
-- Items are written only through the RPCs.
create trigger reconciliation_items_rpc_only before insert or update on public.reconciliation_items
  for each row execute function public.guard_recon_rpc_only();

-- ===========================================================================
-- 6. reconciliation_audit_events — append-only (RPC insert only; no update/delete).
-- ===========================================================================
create table public.reconciliation_audit_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  reconciliation_id uuid references public.account_reconciliations (id) on delete cascade,
  action text not null check (action in (
    'created', 'match_confirmed', 'line_ignored', 'adjustment_created', 'completed', 'reopened', 'archived')),
  actor_id uuid references auth.users (id) on delete set null,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index reconciliation_audit_household_idx on public.reconciliation_audit_events (household_id);
create index reconciliation_audit_recon_idx on public.reconciliation_audit_events (reconciliation_id, created_at);
create trigger reconciliation_audit_rpc_only before insert or update on public.reconciliation_audit_events
  for each row execute function public.guard_recon_rpc_only();

-- ===========================================================================
-- 7. Reconciled-transaction lock — once a reconciliation is completed, the
--   reconciled effect on that account cannot be altered. The other (unreconciled)
--   side of a transfer stays editable.
-- ===========================================================================
create or replace function public.guard_reconciled_transaction()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_src_locked boolean;
  v_dst_locked boolean;
begin
  select
    bool_or(ri.account_id = old.account_id),
    bool_or(ri.account_id = old.to_account_id)
  into v_src_locked, v_dst_locked
  from public.reconciliation_items ri
  join public.account_reconciliations r on r.id = ri.reconciliation_id
  where ri.transaction_id = old.id and ri.is_archived = false and r.status = 'completed';

  if v_src_locked is not true and v_dst_locked is not true then
    return new; -- not reconciled anywhere
  end if;

  -- Existence / date / type changes affect every reconciled effect.
  if new.type is distinct from old.type
     or new.occurred_at is distinct from old.occurred_at
     or new.is_archived is distinct from old.is_archived then
    raise exception 'a reconciled transaction cannot change type, date or archived state';
  end if;
  -- Source side reconciled → source fields are frozen.
  if v_src_locked is true and (
       new.amount is distinct from old.amount
       or new.currency is distinct from old.currency
       or new.account_id is distinct from old.account_id) then
    raise exception 'a reconciled transaction cannot change its amount, currency or account';
  end if;
  -- Destination side reconciled → destination fields are frozen.
  if v_dst_locked is true and (
       new.to_amount is distinct from old.to_amount
       or new.to_currency is distinct from old.to_currency
       or new.to_account_id is distinct from old.to_account_id) then
    raise exception 'a reconciled transfer cannot change its destination amount, currency or account';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_reconciled_transaction() from public, anon, authenticated;
create trigger transactions_reconciled_guard before update on public.transactions
  for each row execute function public.guard_reconciled_transaction();

-- ===========================================================================
-- 8. Data API grants — anon none; authenticated select/insert/update (no DELETE).
-- ===========================================================================
revoke all on table public.bank_statement_imports from anon, authenticated;
revoke all on table public.bank_statement_lines from anon, authenticated;
revoke all on table public.statement_transaction_matches from anon, authenticated;
revoke all on table public.account_reconciliations from anon, authenticated;
revoke all on table public.reconciliation_items from anon, authenticated;
revoke all on table public.reconciliation_audit_events from anon, authenticated;
grant select, insert, update on table public.bank_statement_imports to authenticated;
grant select, insert, update on table public.bank_statement_lines to authenticated;
grant select, insert, update on table public.statement_transaction_matches to authenticated;
grant select, insert, update on table public.account_reconciliations to authenticated;
grant select, insert, update on table public.reconciliation_items to authenticated;
grant select, insert on table public.reconciliation_audit_events to authenticated;

-- ===========================================================================
-- 9. RLS — member reads; owner/admin/member write; viewer read-only.
-- ===========================================================================
alter table public.bank_statement_imports enable row level security;
alter table public.bank_statement_lines enable row level security;
alter table public.statement_transaction_matches enable row level security;
alter table public.account_reconciliations enable row level security;
alter table public.reconciliation_items enable row level security;
alter table public.reconciliation_audit_events enable row level security;

-- Explicit membership-scoped policies. `m` = a household membership row for the
-- caller; SELECT = any member, write = owner/admin/member (viewers read-only).
do $$
declare
  tbl text;
  rw_tables text[] := array[
    'bank_statement_imports','bank_statement_lines','statement_transaction_matches',
    'account_reconciliations','reconciliation_items'];
  all_tables text[] := array[
    'bank_statement_imports','bank_statement_lines','statement_transaction_matches',
    'account_reconciliations','reconciliation_items','reconciliation_audit_events'];
begin
  foreach tbl in array all_tables loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (exists (select 1 from public.household_members m where m.household_id = %1$s.household_id and m.user_id = (select auth.uid())))', tbl);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (exists (select 1 from public.household_members m where m.household_id = %1$s.household_id and m.user_id = (select auth.uid()) and m.role in (''owner'',''admin'',''member'')))', tbl);
  end loop;
  foreach tbl in array rw_tables loop
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (exists (select 1 from public.household_members m where m.household_id = %1$s.household_id and m.user_id = (select auth.uid()) and m.role in (''owner'',''admin'',''member''))) with check (exists (select 1 from public.household_members m where m.household_id = %1$s.household_id and m.user_id = (select auth.uid()) and m.role in (''owner'',''admin'',''member'')))', tbl);
  end loop;
end $$;

-- ===========================================================================
-- 10. record_reconciliation_audit — internal helper (sets the marker); only
--   callable by the other RPCs (it enables the guard itself, so a direct call
--   still needs membership via RLS).
-- ===========================================================================
create or replace function public.record_reconciliation_audit(
  p_household_id uuid, p_reconciliation_id uuid, p_action text, p_metadata jsonb default '{}')
  returns void language plpgsql security invoker set search_path = ''
as $$
begin
  perform set_config('app.recon_ctx', 'on', true);
  insert into public.reconciliation_audit_events (household_id, reconciliation_id, action, actor_id, metadata)
  values (p_household_id, p_reconciliation_id, p_action, (select auth.uid()), coalesce(p_metadata, '{}'));
end;
$$;
revoke all on function public.record_reconciliation_audit(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.record_reconciliation_audit(uuid, uuid, text, jsonb) to authenticated;

-- ===========================================================================
-- 11. create_account_reconciliation — a draft container (idempotent, audited).
-- ===========================================================================
create or replace function public.create_account_reconciliation(
  p_client_request_id uuid, p_account_id uuid, p_opening_balance text, p_closing_balance text,
  p_period_start date default null, p_period_end date default null,
  p_import_id uuid default null, p_note text default null)
  returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_acc public.accounts;
  v_id uuid;
  v_existing uuid;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select id into v_existing from public.account_reconciliations where client_request_id = p_client_request_id;
  if v_existing is not null then return v_existing; end if;
  select * into v_acc from public.accounts where id = p_account_id;
  if v_acc.id is null then raise exception 'account not found'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_acc.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;

  insert into public.account_reconciliations (
    household_id, account_id, currency, period_start, period_end,
    statement_opening_balance, statement_closing_balance, status, import_id, client_request_id, note)
  values (
    v_acc.household_id, p_account_id, v_acc.currency, p_period_start, p_period_end,
    p_opening_balance::numeric(20,4), p_closing_balance::numeric(20,4), 'draft', p_import_id, p_client_request_id, p_note)
  returning id into v_id;
  perform public.record_reconciliation_audit(v_acc.household_id, v_id, 'created', '{}');
  return v_id;
exception when unique_violation then
  select id into v_existing from public.account_reconciliations where client_request_id = p_client_request_id;
  if v_existing is not null then return v_existing; end if;
  raise;
end;
$$;
revoke all on function public.create_account_reconciliation(uuid, uuid, text, text, date, date, uuid, text) from public, anon;
grant execute on function public.create_account_reconciliation(uuid, uuid, text, text, date, date, uuid, text) to authenticated;

-- ===========================================================================
-- 12. confirm/unconfirm a match. Confirm validates: the transaction affects the
--   account, currencies match, signs are compatible, and the allocation never
--   exceeds the line or the transaction's effect on that account.
-- ===========================================================================
create or replace function public.confirm_statement_match(p_match_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m public.statement_transaction_matches;
  v_line public.bank_statement_lines;
  v_effect numeric(20,4);
  v_eff_currency text;
  v_line_abs numeric(20,4);
  v_alloc_confirmed numeric(20,4);
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_m from public.statement_transaction_matches where id = p_match_id for update;
  if v_m.id is null then raise exception 'match not found'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_m.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;
  if v_m.status = 'confirmed' then return; end if;

  select * into v_line from public.bank_statement_lines where id = v_m.statement_line_id for update;
  select effect, currency into v_effect, v_eff_currency from public.transaction_effects
    where transaction_id = v_m.transaction_id and account_id = v_m.account_id and is_archived = false;
  if v_effect is null then raise exception 'the transaction does not affect this account'; end if;
  if v_eff_currency is distinct from v_line.currency then raise exception 'currency mismatch'; end if;
  -- Compatible sign: the line delta and the transaction effect point the same way.
  if sign(v_line.balance_delta) <> 0 and sign(v_effect) <> 0
     and sign(v_line.balance_delta) <> sign(v_effect) then
    raise exception 'incompatible sign between the line and the transaction';
  end if;
  -- Allocation cannot exceed the line's absolute delta.
  v_line_abs := abs(v_line.balance_delta);
  select coalesce(sum(allocated_amount), 0) into v_alloc_confirmed
    from public.statement_transaction_matches
    where statement_line_id = v_m.statement_line_id and status = 'confirmed' and id <> p_match_id;
  if v_alloc_confirmed + v_m.allocated_amount > v_line_abs then
    raise exception 'the confirmed allocation exceeds the statement line amount';
  end if;
  -- Allocation cannot exceed the transaction's absolute effect on the account.
  select coalesce(sum(allocated_amount), 0) into v_alloc_confirmed
    from public.statement_transaction_matches
    where transaction_id = v_m.transaction_id and account_id = v_m.account_id and status = 'confirmed' and id <> p_match_id;
  if v_alloc_confirmed + v_m.allocated_amount > abs(v_effect) then
    raise exception 'the confirmed allocation exceeds the transaction effect on this account';
  end if;

  perform set_config('app.recon_ctx', 'on', true);
  update public.statement_transaction_matches
    set status = 'confirmed', confirmed_by = v_uid, confirmed_at = now()
    where id = p_match_id;
  update public.bank_statement_lines set status = 'matched' where id = v_m.statement_line_id;
end;
$$;
revoke all on function public.confirm_statement_match(uuid) from public, anon;
grant execute on function public.confirm_statement_match(uuid) to authenticated;

create or replace function public.unconfirm_statement_match(p_match_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m public.statement_transaction_matches;
  v_remaining int;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_m from public.statement_transaction_matches where id = p_match_id for update;
  if v_m.id is null then raise exception 'match not found'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_m.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;
  -- Cannot unconfirm a match that belongs to a completed reconciliation item.
  if exists (select 1 from public.reconciliation_items ri
      join public.account_reconciliations r on r.id = ri.reconciliation_id
      where ri.transaction_id = v_m.transaction_id and ri.account_id = v_m.account_id and r.status = 'completed')
  then raise exception 'reopen the reconciliation before unconfirming this match'; end if;

  perform set_config('app.recon_ctx', 'on', true);
  update public.statement_transaction_matches set status = 'proposed', confirmed_by = null, confirmed_at = null
    where id = p_match_id;
  select count(*) into v_remaining from public.statement_transaction_matches
    where statement_line_id = v_m.statement_line_id and status = 'confirmed';
  if v_remaining = 0 then
    update public.bank_statement_lines set status = 'suggested'
      where id = v_m.statement_line_id and status = 'matched';
  end if;
end;
$$;
revoke all on function public.unconfirm_statement_match(uuid) from public, anon;
grant execute on function public.unconfirm_statement_match(uuid) to authenticated;

-- ===========================================================================
-- 13. complete_account_reconciliation — atomic finalize. All lines resolved,
--   difference = 0, mark reconciled transactions cleared, create items, audit.
-- ===========================================================================
create or replace function public.complete_account_reconciliation(p_reconciliation_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.account_reconciliations;
  v_unresolved int;
  v_movements numeric(20,4);
  v_calc numeric(20,4);
  v_diff numeric(20,4);
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_r from public.account_reconciliations where id = p_reconciliation_id for update;
  if v_r.id is null then raise exception 'reconciliation not found'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_r.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;
  if v_r.status = 'completed' then return; end if;
  if v_r.status not in ('draft', 'reopened') then raise exception 'only a draft can be completed'; end if;

  -- Every line of the reconciled import must be resolved.
  if v_r.import_id is not null then
    select count(*) into v_unresolved from public.bank_statement_lines
      where import_id = v_r.import_id and is_archived = false and status in ('unmatched', 'suggested');
    if v_unresolved > 0 then raise exception 'some statement lines are still unresolved'; end if;
  end if;

  -- Reconciled movements = signed confirmed allocations on this account (lines of
  -- the import, if any). sign follows the transaction effect direction.
  select coalesce(sum(sign(te.effect) * mt.allocated_amount), 0) into v_movements
  from public.statement_transaction_matches mt
  join public.transaction_effects te
    on te.transaction_id = mt.transaction_id and te.account_id = mt.account_id and te.is_archived = false
  join public.bank_statement_lines l on l.id = mt.statement_line_id
  where mt.account_id = v_r.account_id and mt.status = 'confirmed'
    and (v_r.import_id is null or l.import_id = v_r.import_id);

  v_calc := v_r.statement_opening_balance + v_movements;
  v_diff := v_r.statement_closing_balance - v_calc;
  if v_diff <> 0 then
    raise exception 'the reconciliation does not balance (difference %); create a balance adjustment first', v_diff;
  end if;

  perform set_config('app.recon_ctx', 'on', true);
  -- Snapshot the reconciled effects as items and clear the transactions.
  insert into public.reconciliation_items (household_id, reconciliation_id, transaction_id, account_id, effect_amount, statement_line_id)
  select distinct on (mt.transaction_id, mt.account_id)
    v_r.household_id, v_r.id, mt.transaction_id, mt.account_id, te.effect, mt.statement_line_id
  from public.statement_transaction_matches mt
  join public.transaction_effects te
    on te.transaction_id = mt.transaction_id and te.account_id = mt.account_id and te.is_archived = false
  join public.bank_statement_lines l on l.id = mt.statement_line_id
  where mt.account_id = v_r.account_id and mt.status = 'confirmed'
    and (v_r.import_id is null or l.import_id = v_r.import_id);

  update public.transactions set status = 'cleared'
    where id in (select transaction_id from public.reconciliation_items
                 where reconciliation_id = v_r.id and is_archived = false)
      and status <> 'cleared';

  update public.account_reconciliations
    set status = 'completed', calculated_closing_balance = v_calc, difference = 0,
        completed_by = v_uid, completed_at = now()
    where id = v_r.id;
  perform public.record_reconciliation_audit(v_r.household_id, v_r.id, 'completed',
    jsonb_build_object('calculated', v_calc));
end;
$$;
revoke all on function public.complete_account_reconciliation(uuid) from public, anon;
grant execute on function public.complete_account_reconciliation(uuid) to authenticated;

-- ===========================================================================
-- 14. create_reconciliation_adjustment — an explicit adjustment transaction for
--   the current difference. Never automatic; requires a reason; idempotent.
-- ===========================================================================
create or replace function public.create_reconciliation_adjustment(
  p_client_request_id uuid, p_reconciliation_id uuid, p_amount text, p_date date, p_reason text)
  returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.account_reconciliations;
  v_amount numeric(20,4) := p_amount::numeric(20,4);
  v_txn uuid;
  v_existing uuid;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select id into v_existing from public.transactions where client_request_id = p_client_request_id;
  if v_existing is not null then return v_existing; end if;
  select * into v_r from public.account_reconciliations where id = p_reconciliation_id for update;
  if v_r.id is null then raise exception 'reconciliation not found'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_r.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;
  if p_reason is null or char_length(trim(p_reason)) = 0 then raise exception 'a reason is required'; end if;
  if v_amount = 0 then raise exception 'the adjustment amount cannot be zero'; end if;

  insert into public.transactions (household_id, type, status, source, account_id, currency, amount, occurred_at, description, client_request_id)
  values (v_r.household_id, 'adjustment', 'cleared', 'manual', v_r.account_id, v_r.currency, v_amount, p_date, p_reason, p_client_request_id)
  returning id into v_txn;
  perform public.record_reconciliation_audit(v_r.household_id, v_r.id, 'adjustment_created',
    jsonb_build_object('amount', v_amount));
  return v_txn;
exception when unique_violation then
  select id into v_existing from public.transactions where client_request_id = p_client_request_id;
  if v_existing is not null then return v_existing; end if;
  raise;
end;
$$;
revoke all on function public.create_reconciliation_adjustment(uuid, uuid, text, date, text) from public, anon;
grant execute on function public.create_reconciliation_adjustment(uuid, uuid, text, date, text) to authenticated;

-- ===========================================================================
-- 15. reopen_account_reconciliation — only the account's latest completed one.
-- ===========================================================================
create or replace function public.reopen_account_reconciliation(p_reconciliation_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.account_reconciliations;
  v_later int;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_r from public.account_reconciliations where id = p_reconciliation_id for update;
  if v_r.id is null then raise exception 'reconciliation not found'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_r.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;
  if v_r.status <> 'completed' then raise exception 'only a completed reconciliation can be reopened'; end if;
  -- Refuse if a later completed reconciliation exists for the account.
  select count(*) into v_later from public.account_reconciliations
    where account_id = v_r.account_id and status = 'completed' and id <> v_r.id
      and completed_at > v_r.completed_at;
  if v_later > 0 then raise exception 'reopen the later reconciliation first'; end if;

  perform set_config('app.recon_ctx', 'on', true);
  -- Unlock: archiving the items releases the transaction lock (the lock only
  -- considers non-archived items of completed reconciliations). No physical
  -- delete; the created transactions themselves are never removed.
  update public.reconciliation_items set is_archived = true
    where reconciliation_id = v_r.id and is_archived = false;
  update public.account_reconciliations set status = 'reopened', reopened_by = v_uid, reopened_at = now()
    where id = v_r.id;
  perform public.record_reconciliation_audit(v_r.household_id, v_r.id, 'reopened', '{}');
end;
$$;
revoke all on function public.reopen_account_reconciliation(uuid) from public, anon;
grant execute on function public.reopen_account_reconciliation(uuid) to authenticated;

-- ===========================================================================
-- 16. create_transaction_from_statement_line — user confirms type & category.
--   asset: income (delta>0) / expense (delta<0). Liability payment must be a
--   transfer (source account chosen) — handled by passing p_source_account_id.
--   Idempotent; links a confirmed match; respects transactions invariants.
-- ===========================================================================
create or replace function public.create_transaction_from_statement_line(
  p_client_request_id uuid, p_line_id uuid, p_type text, p_category_id uuid default null,
  p_source_account_id uuid default null, p_transfer_exchange_rate text default null,
  p_to_amount text default null)
  returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_line public.bank_statement_lines;
  v_acc public.accounts;
  v_src public.accounts;
  v_amount numeric(20,4);
  v_txn uuid;
  v_match uuid;
  v_existing uuid;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select id into v_existing from public.transactions where client_request_id = p_client_request_id;
  if v_existing is not null then return v_existing; end if;
  select * into v_line from public.bank_statement_lines where id = p_line_id for update;
  if v_line.id is null then raise exception 'statement line not found'; end if;
  select * into v_acc from public.accounts where id = v_line.account_id;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_line.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;
  v_amount := abs(v_line.balance_delta);
  if v_amount = 0 then raise exception 'the line has no amount'; end if;

  if p_type = 'income' then
    if v_line.balance_delta <= 0 then raise exception 'income needs a positive delta'; end if;
    insert into public.transactions (household_id, type, status, source, account_id, category_id, currency, amount, occurred_at, description, client_request_id)
    values (v_line.household_id, 'income', 'cleared', 'import', v_line.account_id, p_category_id, v_line.currency, v_amount, v_line.booking_date, v_line.description, p_client_request_id)
    returning id into v_txn;
  elsif p_type = 'expense' then
    if v_line.balance_delta >= 0 then raise exception 'expense needs a negative delta'; end if;
    insert into public.transactions (household_id, type, status, source, account_id, category_id, currency, amount, occurred_at, description, client_request_id)
    values (v_line.household_id, 'expense', 'cleared', 'import', v_line.account_id, p_category_id, v_line.currency, v_amount, v_line.booking_date, v_line.description, p_client_request_id)
    returning id into v_txn;
  elsif p_type = 'transfer' then
    if p_source_account_id is null then raise exception 'a transfer needs the other account'; end if;
    select * into v_src from public.accounts where id = p_source_account_id;
    if v_src.id is null or v_src.household_id <> v_line.household_id then raise exception 'source account not in household'; end if;
    if p_source_account_id = v_line.account_id then raise exception 'source and destination must differ'; end if;
    -- Cross-currency statement transfers need a confirmed rate (deferred to 3C.5b).
    if v_src.currency <> v_line.currency then
      raise exception 'a cross-currency transfer from a statement line is not supported here';
    end if;
    -- The statement account is the transfer destination when money comes in
    -- (delta > 0), else the source. Same-currency legs are equal.
    if v_line.balance_delta > 0 then
      insert into public.transactions (household_id, type, status, source, account_id, currency, amount, to_account_id, to_currency, to_amount, occurred_at, description, client_request_id)
      values (v_line.household_id, 'transfer', 'cleared', 'import', p_source_account_id, v_src.currency,
        v_amount, v_line.account_id, v_line.currency, v_amount, v_line.booking_date, v_line.description, p_client_request_id)
      returning id into v_txn;
    else
      insert into public.transactions (household_id, type, status, source, account_id, currency, amount, to_account_id, to_currency, to_amount, occurred_at, description, client_request_id)
      values (v_line.household_id, 'transfer', 'cleared', 'import', v_line.account_id, v_line.currency, v_amount,
        p_source_account_id, v_src.currency, v_amount, v_line.booking_date, v_line.description, p_client_request_id)
      returning id into v_txn;
    end if;
  else
    raise exception 'invalid transaction type';
  end if;

  -- Link a confirmed match on the statement account and mark the line created.
  perform set_config('app.recon_ctx', 'on', true);
  insert into public.statement_transaction_matches (household_id, statement_line_id, transaction_id, account_id, allocated_amount, status, confirmed_by, confirmed_at, reasons)
  values (v_line.household_id, p_line_id, v_txn, v_line.account_id, v_amount, 'confirmed', v_uid, now(), array['created_from_line'])
  returning id into v_match;
  update public.bank_statement_lines set status = 'created' where id = p_line_id;
  return v_txn;
exception when unique_violation then
  select id into v_existing from public.transactions where client_request_id = p_client_request_id;
  if v_existing is not null then return v_existing; end if;
  raise;
end;
$$;
revoke all on function public.create_transaction_from_statement_line(uuid, uuid, text, uuid, uuid, text, text) from public, anon;
grant execute on function public.create_transaction_from_statement_line(uuid, uuid, text, uuid, uuid, text, text) to authenticated;
