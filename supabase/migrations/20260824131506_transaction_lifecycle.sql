-- Gate 23: checked archive/restore lifecycle for Money transactions.
--
-- A transaction is one ledger fact. A transfer still has one row with both
-- legs, so archive/restore flips one flag under one row lock and can never
-- apply only half of the transfer. Rows owned by receipts, debt payments,
-- savings-interest events or recurring occurrences remain controlled by their
-- parent lifecycle. Direct is_archived writes are closed for API callers.
--
-- Rollback rehearsal: remove list_archived_transactions_page and its partial
-- index, remove archive_transaction/restore_transaction and the lifecycle
-- trigger/function, then restore guard_transaction_owner() from
-- 20260821215621_debt_payment_restore_and_line_lifecycle.sql. No table data,
-- amount, currency, FX snapshot or relationship is migrated by this file.

-- ---------------------------------------------------------------------------
-- 1. Parent ownership remains permanent, even while the parent is archived.
-- ---------------------------------------------------------------------------
create or replace function public.guard_transaction_owner()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.is_archived is not distinct from old.is_archived
     and new.type is not distinct from old.type
     and new.amount is not distinct from old.amount
     and new.currency is not distinct from old.currency
     and new.account_id is not distinct from old.account_id
     and new.to_account_id is not distinct from old.to_account_id
     and new.to_amount is not distinct from old.to_amount
     and new.to_currency is not distinct from old.to_currency
     and new.occurred_at is not distinct from old.occurred_at then
    return new;
  end if;

  -- Existing owning RPCs keep their parent and transaction rows synchronized.
  if coalesce(current_setting('app.receipt_ctx', true), '') = 'on'
     or coalesce(current_setting('app.debt_payment_ctx', true), '') = 'on'
     or coalesce(current_setting('app.savings_ctx', true), '') = 'on'
     or coalesce(current_setting('app.recon_ctx', true), '') = 'on' then
    return new;
  end if;

  if exists (select 1 from public.receipts r where r.transaction_id = new.id) then
    raise exception 'this transaction belongs to a receipt';
  end if;

  if exists (
    select 1 from public.debt_payments p
    where new.id in (p.principal_transaction_id, p.interest_transaction_id, p.fee_transaction_id)
  ) then
    raise exception 'this transaction belongs to a debt payment';
  end if;

  -- Ownership does not disappear when the event is archived. Only the event's
  -- own restore can reactivate every linked leg together.
  if exists (
    select 1 from public.savings_interest_events e
    where new.id in (e.income_transaction_id, e.withholding_transaction_id, e.fee_transaction_id)
  ) then
    raise exception 'this transaction belongs to an interest event';
  end if;

  -- The occurrence owns its linked transaction in every status. A status
  -- transition must not turn a parent-owned row into a generic Money row.
  if exists (
    select 1 from public.recurring_occurrences o
    where o.transaction_id = new.id
  ) then
    raise exception 'this transaction paid a scheduled bill';
  end if;

  return new;
end;
$$;
revoke all on function public.guard_transaction_owner() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Direct archive-state writes are closed. Parent RPCs retain their existing
--    narrow contexts; the generic lifecycle context is scoped to one exact id.
-- ---------------------------------------------------------------------------
create or replace function public.guard_transaction_lifecycle_write()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.is_archived is not distinct from old.is_archived then
    return new;
  end if;

  if coalesce(current_setting('app.receipt_ctx', true), '') = 'on'
     or coalesce(current_setting('app.debt_payment_ctx', true), '') = 'on'
     or coalesce(current_setting('app.savings_ctx', true), '') = 'on'
     or coalesce(current_setting('app.recon_ctx', true), '') = 'on'
     or current_setting('app.transaction_lifecycle_id', true) = old.id::text then
    return new;
  end if;

  raise exception 'transaction archive state must change through its lifecycle function';
end;
$$;
revoke all on function public.guard_transaction_lifecycle_write() from public, anon, authenticated;

-- Alphabetically before the existing owner/reconciliation/rate triggers, so a
-- bare flag write is refused before any derived work is attempted.
create trigger aa_transactions_lifecycle_guard
  before update on public.transactions
  for each row execute function public.guard_transaction_lifecycle_write();

-- ---------------------------------------------------------------------------
-- 3. Generic archive/restore: SECURITY INVOKER, RLS-visible row lock, one flag.
-- ---------------------------------------------------------------------------
create or replace function public.archive_transaction(p_transaction_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_archived boolean;
  v_rows integer;
begin
  if p_transaction_id is null then
    raise exception 'transaction id is required';
  end if;

  select t.is_archived into v_archived
  from public.transactions t
  where t.id = p_transaction_id
  for update;

  if not found then
    raise exception 'transaction not found or inaccessible';
  end if;
  if v_archived then
    raise exception 'only an active transaction can be archived';
  end if;

  perform set_config('app.transaction_lifecycle_id', p_transaction_id::text, true);
  begin
    update public.transactions set is_archived = true where id = p_transaction_id;
    get diagnostics v_rows = row_count;
  exception when others then
    perform set_config('app.transaction_lifecycle_id', '', true);
    raise;
  end;
  perform set_config('app.transaction_lifecycle_id', '', true);

  if v_rows <> 1 then
    raise exception 'transaction lifecycle change not permitted';
  end if;
end;
$$;

create or replace function public.restore_transaction(p_transaction_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_archived boolean;
  v_account_archived boolean;
  v_rows integer;
begin
  if p_transaction_id is null then
    raise exception 'transaction id is required';
  end if;

  select t.is_archived,
         a.is_archived or coalesce(ta.is_archived, false)
    into v_archived, v_account_archived
  from public.transactions t
  join public.accounts a on a.id = t.account_id
  left join public.accounts ta on ta.id = t.to_account_id
  where t.id = p_transaction_id
  for update of t;

  if not found then
    raise exception 'transaction not found or inaccessible';
  end if;
  if not v_archived then
    raise exception 'only an archived transaction can be restored';
  end if;
  if v_account_archived then
    raise exception 'restore the transaction accounts first';
  end if;

  perform set_config('app.transaction_lifecycle_id', p_transaction_id::text, true);
  begin
    update public.transactions set is_archived = false where id = p_transaction_id;
    get diagnostics v_rows = row_count;
  exception when others then
    perform set_config('app.transaction_lifecycle_id', '', true);
    raise;
  end;
  perform set_config('app.transaction_lifecycle_id', '', true);

  if v_rows <> 1 then
    raise exception 'transaction lifecycle change not permitted';
  end if;
end;
$$;

revoke all on function public.archive_transaction(uuid) from public, anon;
revoke all on function public.restore_transaction(uuid) from public, anon;
grant execute on function public.archive_transaction(uuid) to authenticated;
grant execute on function public.restore_transaction(uuid) to authenticated;

comment on function public.archive_transaction(uuid) is
  'Gate 23: SECURITY INVOKER soft-archive of one RLS-writable, parent-free transaction row.';
comment on function public.restore_transaction(uuid) is
  'Gate 23: SECURITY INVOKER restore of one RLS-writable, parent-free transaction row whose accounts are active.';

-- ---------------------------------------------------------------------------
-- 4. Archived history is independently bounded and keyset-paginated. It is a
--    read of ledger facts only; owned rows remain visible but their generic
--    restore is rejected by guard_transaction_owner().
-- ---------------------------------------------------------------------------
create index if not exists transactions_household_archived_keyset_idx
  on public.transactions (household_id, occurred_at desc, created_at desc, id desc)
  where is_archived = true;

create or replace function public.list_archived_transactions_page(
  p_household_id uuid,
  p_limit integer default 100,
  p_cursor_occurred_at date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
  returns table(
    id uuid, type text, status text, source text, account_id uuid,
    category_id uuid, amount text, currency text, to_account_id uuid,
    to_amount text, to_currency text, merchant text, description text,
    occurred_at date, created_at timestamptz, base_amount text,
    is_archived boolean
  )
  language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer;
  v_cursor_parts integer;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if p_household_id is null then
    raise exception 'household is required' using errcode = '22023';
  end if;

  v_cursor_parts :=
    (case when p_cursor_occurred_at is null then 0 else 1 end) +
    (case when p_cursor_created_at is null then 0 else 1 end) +
    (case when p_cursor_id is null then 0 else 1 end);
  if v_cursor_parts not in (0, 3) then
    raise exception 'cursor must supply occurred_at, created_at and id together, or none'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;

  v_limit := least(greatest(coalesce(p_limit, 100), 1), 100);

  return query
  select
    t.id, t.type, t.status, t.source, t.account_id, t.category_id,
    t.amount::numeric(20, 4)::text, t.currency, t.to_account_id,
    t.to_amount::numeric(20, 4)::text, t.to_currency,
    t.merchant, t.description, t.occurred_at, t.created_at,
    t.base_amount::numeric(20, 4)::text, t.is_archived
  from public.transactions t
  where t.household_id = p_household_id
    and t.is_archived = true
    and (
      p_cursor_id is null
      or (t.occurred_at, t.created_at, t.id)
         < (p_cursor_occurred_at, p_cursor_created_at, p_cursor_id)
    )
  order by t.occurred_at desc, t.created_at desc, t.id desc
  limit v_limit + 1;
end;
$$;

revoke all on function public.list_archived_transactions_page(uuid, integer, date, timestamptz, uuid)
  from public, anon;
grant execute on function public.list_archived_transactions_page(uuid, integer, date, timestamptz, uuid)
  to authenticated;

comment on function public.list_archived_transactions_page(uuid, integer, date, timestamptz, uuid) is
  'Gate 23: bounded archived transaction history, newest first, with exact money strings and a keyset sentinel.';
