-- ===========================================================================
-- 3C.5c — Synced CSV mapping profiles + atomic many-to-many allocations.
--
-- 1. statement_import_profiles: a per-household, device-independent CSV mapping
--    profile. It stores ONLY the shape of the columns (which statement field maps
--    to which column name) plus parsing options — never credentials, a full
--    account number, file content or example transactions. JSON size is capped.
-- 2. confirm_statement_allocations: one atomic RPC that replaces a statement
--    line's confirmed allocations across several transactions, validating the
--    per-line and per-transaction aggregates before any write (no float, no
--    partial state on failure, retry-safe by replace-semantics).
-- Forward-only. Reuses the 3C.5a foundation (guards, audit, effects view).
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. statement_import_profiles
-- ---------------------------------------------------------------------------
create table public.statement_import_profiles (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 120),
  institution_name text check (institution_name is null or char_length(institution_name) <= 120),
  account_id uuid references public.accounts (id) on delete set null,
  format text not null default 'csv' check (format = 'csv'),
  delimiter text not null check (delimiter in (',', ';', E'\t')),
  encoding text not null default 'utf-8' check (encoding in ('utf-8', 'utf-16le', 'utf-16be')),
  has_header boolean not null default true,
  date_format text not null check (char_length(date_format) between 1 and 32),
  decimal_separator text not null check (decimal_separator in ('.', ',')),
  thousands_separator text check (thousands_separator is null or thousands_separator in ('.', ',', ' ')),
  sign_convention text not null check (sign_convention in ('signed', 'signed_inverted', 'debit_credit')),
  -- Only the mapped field names, as a small JSON object (no data, size-capped).
  column_mapping jsonb not null
    check (jsonb_typeof(column_mapping) = 'object' and pg_column_size(column_mapping) <= 4096),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- account, if present, must belong to the same household.
  constraint statement_import_profiles_account_same_household
    foreign key (account_id, household_id) references public.accounts (id, household_id)
);

-- A profile name is unique among the ACTIVE profiles of a household/account
-- (a null account is treated as a single "any account" bucket).
create unique index statement_import_profiles_name_uk
  on public.statement_import_profiles (
    household_id, coalesce(account_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  where is_archived = false;
create index statement_import_profiles_household_idx on public.statement_import_profiles (household_id);
create index statement_import_profiles_account_idx on public.statement_import_profiles (account_id, household_id);
create index statement_import_profiles_created_by_idx on public.statement_import_profiles (created_by);

-- household_id is immutable; updated_at is maintained.
create trigger statement_import_profiles_set_updated_at before update on public.statement_import_profiles
  for each row execute function public.set_updated_at();
create trigger statement_import_profiles_forbid_household_change before update on public.statement_import_profiles
  for each row execute function public.forbid_household_change();

-- Data API grants — anon none; authenticated select/insert/update (no DELETE).
revoke all on table public.statement_import_profiles from anon, authenticated;
grant select, insert, update on table public.statement_import_profiles to authenticated;

alter table public.statement_import_profiles enable row level security;

-- Any member reads; owner/admin/member write (viewers are read-only).
create policy statement_import_profiles_select on public.statement_import_profiles
  for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = statement_import_profiles.household_id and m.user_id = (select auth.uid())));
create policy statement_import_profiles_insert on public.statement_import_profiles
  for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = statement_import_profiles.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy statement_import_profiles_update on public.statement_import_profiles
  for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = statement_import_profiles.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = statement_import_profiles.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- ---------------------------------------------------------------------------
-- 2. confirm_statement_allocations — atomic many-to-many allocation for a line.
--    Replaces the line's confirmed matches with the given set. Validates the
--    per-line and per-(transaction,account) aggregates BEFORE any write, locks
--    the line and each transaction, archives superseded matches (never deletes),
--    and audits. Retry-safe: re-running with the same input is idempotent.
-- ---------------------------------------------------------------------------
create or replace function public.confirm_statement_allocations(
  p_line_id uuid, p_allocations jsonb, p_client_request_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_line public.bank_statement_lines;
  v_acct uuid;
  v_line_abs numeric(20, 4);
  v_total numeric(20, 4) := 0;
  v_alloc jsonb;
  v_txn uuid;
  v_amount numeric(20, 4);
  v_effect numeric(20, 4);
  v_eff_cur text;
  v_other numeric(20, 4);
  v_count int := 0;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_line from public.bank_statement_lines where id = p_line_id for update;
  if v_line.id is null then raise exception 'statement line not found'; end if;
  v_acct := v_line.account_id;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_line.household_id and m.user_id = v_uid and m.role in ('owner', 'admin', 'member'))
  then raise exception 'not a writable member of this household'; end if;
  if v_line.is_archived then raise exception 'the statement line is archived'; end if;
  if jsonb_typeof(p_allocations) <> 'array' then raise exception 'allocations must be a JSON array'; end if;
  if jsonb_array_length(p_allocations) > 50 then raise exception 'too many allocations'; end if;

  v_line_abs := abs(v_line.balance_delta);

  -- Block any change while these matches are locked by a COMPLETED reconciliation.
  if exists (
    select 1 from public.statement_transaction_matches mt
    join public.reconciliation_items ri
      on ri.transaction_id = mt.transaction_id and ri.account_id = mt.account_id and ri.is_archived = false
    join public.account_reconciliations r on r.id = ri.reconciliation_id
    where mt.statement_line_id = p_line_id and mt.status = 'confirmed' and r.status = 'completed')
  then raise exception 'reopen the reconciliation before changing these allocations'; end if;

  -- ---- Validate everything before any write. Lock each transaction. ----
  for v_alloc in select value from jsonb_array_elements(p_allocations) as t(value)
  loop
    v_txn := (v_alloc ->> 'transaction_id')::uuid;
    v_amount := (v_alloc ->> 'allocated_amount')::numeric(20, 4);
    if v_txn is null then raise exception 'each allocation needs a transaction_id'; end if;
    if v_amount is null or v_amount <= 0 then raise exception 'each allocation amount must be greater than zero'; end if;

    perform 1 from public.transactions where id = v_txn and household_id = v_line.household_id for update;
    if not found then raise exception 'a selected transaction is not in this household'; end if;

    select effect, currency into v_effect, v_eff_cur from public.transaction_effects
      where transaction_id = v_txn and account_id = v_acct and is_archived = false;
    if v_effect is null then raise exception 'a selected transaction does not affect this account'; end if;
    if v_eff_cur is distinct from v_line.currency then raise exception 'currency mismatch'; end if;
    if sign(v_line.balance_delta) <> 0 and sign(v_effect) <> 0 and sign(v_line.balance_delta) <> sign(v_effect) then
      raise exception 'incompatible sign between the line and a transaction';
    end if;

    if exists (
      select 1 from public.reconciliation_items ri
      join public.account_reconciliations r on r.id = ri.reconciliation_id
      where ri.transaction_id = v_txn and ri.account_id = v_acct and ri.is_archived = false and r.status = 'completed')
    then raise exception 'a selected transaction is already reconciled on this account'; end if;

    -- Per-(transaction, account) aggregate across confirmed matches of OTHER lines.
    select coalesce(sum(allocated_amount), 0) into v_other
      from public.statement_transaction_matches
      where transaction_id = v_txn and account_id = v_acct and status = 'confirmed' and statement_line_id <> p_line_id;
    if v_other + v_amount > abs(v_effect) then
      raise exception 'the allocation exceeds a transaction effect on this account';
    end if;

    v_total := v_total + v_amount;
  end loop;

  -- Per-line aggregate: total allocated cannot exceed the line's absolute delta.
  if v_total > v_line_abs then raise exception 'the total allocation exceeds the statement line amount'; end if;

  -- ---- Writes (validation passed) ----
  perform set_config('app.recon_ctx', 'on', true);

  -- Archive existing matches of this line that are not in the new set.
  update public.statement_transaction_matches
    set status = 'archived'
    where statement_line_id = p_line_id
      and status <> 'archived'
      and transaction_id not in (
        select (value ->> 'transaction_id')::uuid from jsonb_array_elements(p_allocations) as t(value));

  -- Upsert each allocation as a confirmed match.
  for v_alloc in select value from jsonb_array_elements(p_allocations) as t(value)
  loop
    v_txn := (v_alloc ->> 'transaction_id')::uuid;
    v_amount := (v_alloc ->> 'allocated_amount')::numeric(20, 4);
    insert into public.statement_transaction_matches (
      household_id, statement_line_id, transaction_id, account_id, allocated_amount, status, confirmed_by, confirmed_at, reasons)
    values (v_line.household_id, p_line_id, v_txn, v_acct, v_amount, 'confirmed', v_uid, now(), array['manual_allocation'])
    on conflict (statement_line_id, transaction_id, account_id) do update
      set allocated_amount = excluded.allocated_amount, status = 'confirmed',
          confirmed_by = v_uid, confirmed_at = now(), reasons = array['manual_allocation'];
    v_count := v_count + 1;
  end loop;

  -- Line status: fully allocated → matched; partial (>0) → suggested (still
  -- unresolved, so completion stays blocked); empty → unmatched.
  if v_count = 0 then
    update public.bank_statement_lines set status = 'unmatched' where id = p_line_id;
  elsif v_total >= v_line_abs then
    update public.bank_statement_lines set status = 'matched' where id = p_line_id;
  else
    update public.bank_statement_lines set status = 'suggested' where id = p_line_id;
  end if;

  perform public.record_reconciliation_audit(v_line.household_id, null, 'match_confirmed',
    jsonb_build_object('statement_line_id', p_line_id, 'allocations', v_count,
      'total_allocated', v_total, 'client_request_id', p_client_request_id));
end;
$$;
revoke all on function public.confirm_statement_allocations(uuid, jsonb, uuid) from public, anon;
grant execute on function public.confirm_statement_allocations(uuid, jsonb, uuid) to authenticated;
