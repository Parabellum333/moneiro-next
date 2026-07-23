-- Etapa 3C.2 — correct debt-payment engine. New migration only.
--
-- A debt payment is total = principal + interest + fee. Only principal reduces
-- the debt (a source->debt transfer); interest and fee are real expenses from
-- the source account. The three component transactions are linked by a new
-- debt_payments row and created together in one atomic, retry-safe RPC.
--
-- Money is numeric in the DB and crosses the RPC boundary as text -> numeric
-- (exact, no float). Every function is SECURITY INVOKER with a fixed empty
-- search_path; EXECUTE is granted only to authenticated. debt_payments is
-- written ONLY through the RPCs — a guard trigger rejects any direct write that
-- did not come from one (the RPCs set a transaction-local marker). No SECURITY
-- DEFINER; RLS is never disabled.

-- ===========================================================================
-- 1. debt_details: last payment date + interest day-count basis (reused by the
--   editable interest estimate; the confirmed amount is what gets stored).
-- ===========================================================================
alter table public.debt_details
  add column last_payment_date date,
  add column interest_basis text
    check (interest_basis is null or interest_basis in ('actual_365', 'actual_360'));

-- ===========================================================================
-- 2. transactions.client_request_id — idempotency for single-transaction RPCs
--   (card interest/fee charges). Partial-unique so only set rows are constrained.
-- ===========================================================================
alter table public.transactions add column client_request_id uuid;
create unique index transactions_client_request_uk
  on public.transactions (client_request_id) where client_request_id is not null;

-- ===========================================================================
-- 3. Stable system categories for debt interest & fees (translated in the app;
--   keys are stable). Seeded for future households (bootstrap) and backfilled
--   for existing ones.
-- ===========================================================================
create or replace function public.ensure_personal_setup()
  returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household uuid;
  v_cc text;
  v_fc text;
  v_loc text;
  v_base text;
  v_tz text;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select country_code, fiscal_residence_country_code, locale, base_currency, timezone
  into v_cc, v_fc, v_loc, v_base, v_tz
  from public.profiles
  where id = v_uid;

  if v_base is null or v_cc is null or v_fc is null
     or v_loc is null or v_tz is null then
    raise exception
      'profile is incomplete; complete onboarding before creating a household';
  end if;

  select id into v_household
  from public.households
  where created_by = v_uid
  order by created_at
  limit 1;

  if v_household is null then
    insert into public.households (name, created_by, base_currency)
    values ('Personal', v_uid, v_base)
    returning id into v_household;

    insert into public.household_members (household_id, user_id, role)
    values (v_household, v_uid, 'owner');
  else
    insert into public.household_members (household_id, user_id, role)
    values (v_household, v_uid, 'owner')
    on conflict (household_id, user_id) do nothing;
  end if;

  insert into public.categories (household_id, key, kind, is_default)
  select v_household, d.key, d.kind, true
  from (values
    ('salary', 'income'), ('business', 'income'),
    ('gifts', 'income'), ('other_income', 'income'),
    ('groceries', 'expense'), ('dining', 'expense'),
    ('transport', 'expense'), ('housing', 'expense'),
    ('utilities', 'expense'), ('health', 'expense'),
    ('shopping', 'expense'), ('entertainment', 'expense'),
    ('education', 'expense'), ('travel', 'expense'),
    ('fees', 'expense'), ('other_expense', 'expense'),
    ('debt_interest', 'expense'), ('debt_fees', 'expense')
  ) as d(key, kind)
  on conflict (household_id, key) where key is not null do nothing;

  return v_household;
end;
$$;
revoke all on function public.ensure_personal_setup() from public;
revoke all on function public.ensure_personal_setup() from anon;
grant execute on function public.ensure_personal_setup() to authenticated;

-- Backfill the two system categories for every existing household.
insert into public.categories (household_id, key, kind, is_default)
select h.id, v.key, 'expense', true
from public.households h
cross join (values ('debt_interest'), ('debt_fees')) as v(key)
on conflict (household_id, key) where key is not null do nothing;

-- ===========================================================================
-- 4. debt_payments — links the component transactions of one payment.
-- ===========================================================================
create table public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  debt_detail_id uuid not null references public.debt_details (id) on delete restrict,
  debt_account_id uuid not null references public.accounts (id) on delete restrict,
  source_account_id uuid not null references public.accounts (id) on delete restrict,
  payment_kind text not null check (payment_kind in ('scheduled', 'extra', 'card_payment')),
  payment_date date not null,
  source_currency text not null check (source_currency ~ '^[A-Z]{3}$'),
  total_source_amount numeric(20, 4) not null check (total_source_amount >= 0),
  principal_source_amount numeric(20, 4) not null check (principal_source_amount >= 0),
  interest_source_amount numeric(20, 4) not null default 0 check (interest_source_amount >= 0),
  fee_source_amount numeric(20, 4) not null default 0 check (fee_source_amount >= 0),
  debt_currency text not null check (debt_currency ~ '^[A-Z]{3}$'),
  principal_debt_amount numeric(20, 4) not null check (principal_debt_amount >= 0),
  transfer_exchange_rate numeric(20, 8)
    check (transfer_exchange_rate is null or transfer_exchange_rate > 0),
  principal_transaction_id uuid not null references public.transactions (id) on delete restrict,
  interest_transaction_id uuid references public.transactions (id) on delete restrict,
  fee_transaction_id uuid references public.transactions (id) on delete restrict,
  fulfills_scheduled_payment boolean not null default false,
  previous_next_payment_date date,
  advanced_next_payment_date date,
  client_request_id uuid not null,
  notes text check (notes is null or char_length(notes) <= 500),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The core invariant: the split adds up exactly.
  constraint debt_payments_total_split check (
    total_source_amount = principal_source_amount + interest_source_amount + fee_source_amount),
  -- Idempotency: a retry with the same request id can never create a duplicate.
  constraint debt_payments_client_request_uk unique (client_request_id),
  constraint debt_payments_same_household_debt
    foreign key (debt_account_id, household_id) references public.accounts (id, household_id),
  constraint debt_payments_same_household_source
    foreign key (source_account_id, household_id) references public.accounts (id, household_id),
  constraint debt_payments_principal_txn_same_household
    foreign key (principal_transaction_id, household_id)
    references public.transactions (id, household_id)
);

create index debt_payments_household_idx on public.debt_payments (household_id);
create index debt_payments_debt_account_idx on public.debt_payments (debt_account_id, household_id);
create index debt_payments_debt_detail_idx on public.debt_payments (debt_detail_id);
create index debt_payments_source_account_idx on public.debt_payments (source_account_id, household_id);
create index debt_payments_date_idx on public.debt_payments (debt_account_id, payment_date);
create index debt_payments_principal_txn_idx on public.debt_payments (principal_transaction_id, household_id);

create trigger debt_payments_set_updated_at before update on public.debt_payments
  for each row execute function public.set_updated_at();
create trigger debt_payments_forbid_household_change before update on public.debt_payments
  for each row execute function public.forbid_household_change();

-- Write guard: debt_payments may only be written from the RPCs, which set a
-- transaction-local marker first. A direct PostgREST write has no marker and is
-- rejected. SECURITY INVOKER, not directly callable.
create or replace function public.guard_debt_payments_rpc_only()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_setting('app.debt_payment_ctx', true) is distinct from 'on' then
    raise exception 'debt_payments is written only through the payment RPCs';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_debt_payments_rpc_only() from public;
revoke all on function public.guard_debt_payments_rpc_only() from anon;
revoke all on function public.guard_debt_payments_rpc_only() from authenticated;
create trigger debt_payments_rpc_only
  before insert or update on public.debt_payments
  for each row execute function public.guard_debt_payments_rpc_only();

-- ===========================================================================
-- 5. Data API grants — anon none; authenticated select/insert/update (no DELETE;
--   the guard trigger still restricts writes to the RPCs).
-- ===========================================================================
revoke all on table public.debt_payments from anon, authenticated;
grant select, insert, update on table public.debt_payments to authenticated;

-- ===========================================================================
-- 6. RLS — member reads; owner/admin/member write; viewer read-only.
-- ===========================================================================
alter table public.debt_payments enable row level security;

create policy debt_payments_select on public.debt_payments for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = debt_payments.household_id and m.user_id = (select auth.uid())));
create policy debt_payments_insert on public.debt_payments for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = debt_payments.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy debt_payments_update on public.debt_payments for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = debt_payments.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = debt_payments.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- ===========================================================================
-- 7. Deterministic schedule advance (weekly/biweekly/monthly). Month arithmetic
--   clamps a day past the month's length to the last day (31 -> 28/30). Pure.
-- ===========================================================================
create or replace function public.advance_debt_due(p_date date, p_freq text)
  returns date language sql immutable set search_path = ''
as $$
  select case p_freq
    when 'weekly' then p_date + 7
    when 'biweekly' then p_date + 14
    else (p_date + interval '1 month')::date
  end;
$$;
revoke all on function public.advance_debt_due(date, text) from public;
revoke all on function public.advance_debt_due(date, text) from anon;
grant execute on function public.advance_debt_due(date, text) to authenticated;

-- ===========================================================================
-- 8. record_debt_payment — the atomic engine. Creates the principal transfer
--   (source->debt), the interest expense and the fee expense (each only when >
--   0), links them via debt_payments, and optionally advances the schedule.
--   Retry-safe (same client_request_id returns the same payment) and
--   concurrency-safe (locks the debt; cannot overpay).
-- ===========================================================================
create or replace function public.record_debt_payment(
  p_client_request_id uuid,
  p_debt_account_id uuid,
  p_source_account_id uuid,
  p_payment_kind text,
  p_payment_date date,
  p_total_source_amount text,
  p_principal_source_amount text,
  p_interest_source_amount text,
  p_fee_source_amount text,
  p_principal_debt_amount text,
  p_transfer_exchange_rate text default null,
  p_fulfills_scheduled_payment boolean default false,
  p_notes text default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household uuid;
  v_debt public.debt_details;
  v_src public.accounts;
  v_dst public.accounts;
  v_total numeric(20, 4) := p_total_source_amount::numeric(20, 4);
  v_principal numeric(20, 4) := p_principal_source_amount::numeric(20, 4);
  v_interest numeric(20, 4) := p_interest_source_amount::numeric(20, 4);
  v_fee numeric(20, 4) := p_fee_source_amount::numeric(20, 4);
  v_principal_debt numeric(20, 4) := p_principal_debt_amount::numeric(20, 4);
  v_rate numeric(20, 8) := p_transfer_exchange_rate::numeric(20, 8);
  v_outstanding numeric(20, 4);
  v_int_cat uuid;
  v_fee_cat uuid;
  v_principal_txn uuid;
  v_interest_txn uuid := null;
  v_fee_txn uuid := null;
  v_existing uuid;
  v_prev_next date;
  v_new_next date := null;
  v_fulfills boolean := false;
  v_payment uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  -- Fast path for a plain retry (no contention).
  select id into v_existing from public.debt_payments where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  -- Lock the debt: serializes concurrent payments to it (no overpay races).
  select * into v_debt from public.debt_details
    where account_id = p_debt_account_id for update;
  if not found then
    raise exception 'no debt details for the destination account';
  end if;
  v_household := v_debt.household_id;

  -- Re-check idempotency under the lock (loser of a concurrent race returns here).
  select id into v_existing from public.debt_payments where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  -- Authorization.
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_household and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;

  select * into v_dst from public.accounts where id = p_debt_account_id;
  select * into v_src from public.accounts where id = p_source_account_id;
  if v_src.id is null then
    raise exception 'source account not found';
  end if;

  -- Structural checks.
  if v_src.household_id <> v_household then
    raise exception 'source account is not in the same household';
  end if;
  if p_source_account_id = p_debt_account_id then
    raise exception 'source and destination must differ';
  end if;
  if v_dst.is_liability is distinct from true then
    raise exception 'destination is not a liability account';
  end if;
  if v_src.is_liability is distinct from false then
    raise exception 'source must be an asset account';
  end if;
  if v_src.is_archived then
    raise exception 'source account is archived';
  end if;
  if p_payment_kind not in ('scheduled', 'extra', 'card_payment') then
    raise exception 'invalid payment kind';
  end if;

  -- Amount checks (the split must be exact; a payment must include principal).
  if v_principal < 0 or v_interest < 0 or v_fee < 0 or v_total < 0 then
    raise exception 'amounts must be non-negative';
  end if;
  if v_total <> v_principal + v_interest + v_fee then
    raise exception 'total must equal principal + interest + fee';
  end if;
  if v_principal <= 0 then
    raise exception 'a payment must include a positive principal';
  end if;
  if v_principal_debt <= 0 then
    raise exception 'principal in the debt currency must be positive';
  end if;
  if p_payment_kind = 'card_payment' and (v_interest <> 0 or v_fee <> 0) then
    raise exception 'a card payment is principal-only';
  end if;

  -- Currency & exchange rate (never invented; validated exactly).
  if v_src.currency = v_dst.currency then
    if v_principal_debt <> v_principal then
      raise exception 'same-currency principal must match';
    end if;
    v_rate := 1;
  else
    if v_rate is null or v_rate <= 0 then
      raise exception 'an exchange rate is required for a cross-currency payment';
    end if;
    if v_principal_debt <> round(v_principal * v_rate, 4) then
      raise exception 'principal in the debt currency does not match the rate';
    end if;
  end if;

  -- No overpay: principal (debt currency) cannot exceed the outstanding debt.
  select -balance into v_outstanding from public.account_balances
    where account_id = p_debt_account_id;
  v_outstanding := coalesce(v_outstanding, 0);
  if v_principal_debt > v_outstanding then
    raise exception 'principal exceeds the outstanding debt';
  end if;

  -- System categories (seeded/backfilled; created here only as a safety net).
  select id into v_int_cat from public.categories
    where household_id = v_household and key = 'debt_interest';
  select id into v_fee_cat from public.categories
    where household_id = v_household and key = 'debt_fees';
  if v_int_cat is null then
    insert into public.categories (household_id, key, kind, is_default)
    values (v_household, 'debt_interest', 'expense', true)
    on conflict (household_id, key) where key is not null do nothing;
    select id into v_int_cat from public.categories
      where household_id = v_household and key = 'debt_interest';
  end if;
  if v_fee_cat is null then
    insert into public.categories (household_id, key, kind, is_default)
    values (v_household, 'debt_fees', 'expense', true)
    on conflict (household_id, key) where key is not null do nothing;
    select id into v_fee_cat from public.categories
      where household_id = v_household and key = 'debt_fees';
  end if;

  -- A) Principal — a source -> debt transfer. Only this reduces the debt.
  insert into public.transactions (
    household_id, type, status, source, account_id, currency, amount,
    to_account_id, to_currency, to_amount, occurred_at, description
  ) values (
    v_household, 'transfer', 'cleared', 'manual', p_source_account_id,
    v_src.currency, v_principal, p_debt_account_id, v_dst.currency,
    v_principal_debt, p_payment_date, p_notes
  ) returning id into v_principal_txn;

  -- B) Interest — a separate expense from the source, category debt_interest.
  if v_interest > 0 then
    insert into public.transactions (
      household_id, type, status, source, account_id, category_id, currency,
      amount, occurred_at, description
    ) values (
      v_household, 'expense', 'cleared', 'manual', p_source_account_id, v_int_cat,
      v_src.currency, v_interest, p_payment_date, p_notes
    ) returning id into v_interest_txn;
  end if;

  -- C) Fee — a separate expense from the source, category debt_fees.
  if v_fee > 0 then
    insert into public.transactions (
      household_id, type, status, source, account_id, category_id, currency,
      amount, occurred_at, description
    ) values (
      v_household, 'expense', 'cleared', 'manual', p_source_account_id, v_fee_cat,
      v_src.currency, v_fee, p_payment_date, p_notes
    ) returning id into v_fee_txn;
  end if;

  -- Schedule: a scheduled payment that fulfils the instalment advances the due
  -- date; an extra payment never changes it.
  v_prev_next := v_debt.next_payment_date;
  if p_payment_kind = 'scheduled' and p_fulfills_scheduled_payment and v_prev_next is not null then
    v_new_next := public.advance_debt_due(v_prev_next, v_debt.payment_frequency);
    v_fulfills := true;
    update public.debt_details
      set next_payment_date = v_new_next, last_payment_date = p_payment_date
      where id = v_debt.id;
  end if;

  -- Enable the write guard, then record the payment.
  perform set_config('app.debt_payment_ctx', 'on', true);
  insert into public.debt_payments (
    household_id, debt_detail_id, debt_account_id, source_account_id,
    payment_kind, payment_date, source_currency, total_source_amount,
    principal_source_amount, interest_source_amount, fee_source_amount,
    debt_currency, principal_debt_amount, transfer_exchange_rate,
    principal_transaction_id, interest_transaction_id, fee_transaction_id,
    fulfills_scheduled_payment, previous_next_payment_date,
    advanced_next_payment_date, client_request_id, notes
  ) values (
    v_household, v_debt.id, p_debt_account_id, p_source_account_id,
    p_payment_kind, p_payment_date, v_src.currency, v_total,
    v_principal, v_interest, v_fee, v_dst.currency, v_principal_debt, v_rate,
    v_principal_txn, v_interest_txn, v_fee_txn,
    v_fulfills, case when v_fulfills then v_prev_next else null end, v_new_next,
    p_client_request_id, p_notes
  ) returning id into v_payment;

  return v_payment;
exception when unique_violation then
  -- A concurrent call with the same request id won the race: return its payment.
  select id into v_existing from public.debt_payments where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  raise;
end;
$$;
revoke all on function public.record_debt_payment(
  uuid, uuid, uuid, text, date, text, text, text, text, text, text, boolean, text) from public;
revoke all on function public.record_debt_payment(
  uuid, uuid, uuid, text, date, text, text, text, text, text, text, boolean, text) from anon;
grant execute on function public.record_debt_payment(
  uuid, uuid, uuid, text, date, text, text, text, text, text, text, boolean, text) to authenticated;

-- ===========================================================================
-- 9. record_card_charge — records interest or a fee already applied by the card
--   issuer as an expense on the card (increases the debt). Never invents a
--   value. Retry-safe via transactions.client_request_id.
-- ===========================================================================
create or replace function public.record_card_charge(
  p_client_request_id uuid,
  p_card_account_id uuid,
  p_charge_kind text,
  p_amount text,
  p_charge_date date,
  p_notes text default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_card public.accounts;
  v_amount numeric(20, 4) := p_amount::numeric(20, 4);
  v_key text;
  v_cat uuid;
  v_txn uuid;
  v_existing uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select id into v_existing from public.transactions where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_card from public.accounts where id = p_card_account_id;
  if v_card.id is null then
    raise exception 'account not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_card.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_card.is_liability is distinct from true then
    raise exception 'charges apply only to a liability account';
  end if;
  if v_amount <= 0 then
    raise exception 'amount must be positive';
  end if;
  if p_charge_kind not in ('interest', 'fee') then
    raise exception 'invalid charge kind';
  end if;
  v_key := case p_charge_kind when 'interest' then 'debt_interest' else 'debt_fees' end;

  select id into v_cat from public.categories where household_id = v_card.household_id and key = v_key;
  if v_cat is null then
    insert into public.categories (household_id, key, kind, is_default)
    values (v_card.household_id, v_key, 'expense', true)
    on conflict (household_id, key) where key is not null do nothing;
    select id into v_cat from public.categories where household_id = v_card.household_id and key = v_key;
  end if;

  insert into public.transactions (
    household_id, type, status, source, account_id, category_id, currency,
    amount, occurred_at, description, client_request_id
  ) values (
    v_card.household_id, 'expense', 'cleared', 'manual', p_card_account_id, v_cat,
    v_card.currency, v_amount, p_charge_date, p_notes, p_client_request_id
  ) returning id into v_txn;

  return v_txn;
exception when unique_violation then
  select id into v_existing from public.transactions where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  raise;
end;
$$;
revoke all on function public.record_card_charge(uuid, uuid, text, text, date, text) from public;
revoke all on function public.record_card_charge(uuid, uuid, text, text, date, text) from anon;
grant execute on function public.record_card_charge(uuid, uuid, text, text, date, text) to authenticated;

-- ===========================================================================
-- 10. archive_debt_payment — reverses a payment atomically. Archives all
--   component transactions and the payment, restores the schedule only when no
--   later payment exists (otherwise it refuses: archive in reverse order). No
--   physical delete.
-- ===========================================================================
create or replace function public.archive_debt_payment(p_payment_id uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.debt_payments;
  v_later int;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select * into v_p from public.debt_payments where id = p_payment_id;
  if not found then
    raise exception 'payment not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_p.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_p.is_archived then
    return; -- idempotent
  end if;

  -- Lock the debt to serialize.
  perform 1 from public.debt_details where id = v_p.debt_detail_id for update;

  -- Refuse if a later (non-archived) payment exists for the same debt.
  select count(*) into v_later from public.debt_payments
    where debt_account_id = v_p.debt_account_id and is_archived = false and id <> p_payment_id
      and (payment_date > v_p.payment_date
           or (payment_date = v_p.payment_date and created_at > v_p.created_at));
  if v_later > 0 then
    raise exception 'archive the later payments first (reverse order)';
  end if;

  perform set_config('app.debt_payment_ctx', 'on', true);

  update public.transactions set is_archived = true
    where id in (v_p.principal_transaction_id, v_p.interest_transaction_id, v_p.fee_transaction_id)
      and id is not null;

  update public.debt_payments set is_archived = true where id = p_payment_id;

  -- Restore the schedule if this payment had advanced it.
  if v_p.fulfills_scheduled_payment and v_p.previous_next_payment_date is not null then
    update public.debt_details
      set next_payment_date = v_p.previous_next_payment_date,
          last_payment_date = (
            select max(payment_date) from public.debt_payments
            where debt_account_id = v_p.debt_account_id and is_archived = false
              and id <> p_payment_id)
      where id = v_p.debt_detail_id;
  end if;
end;
$$;
revoke all on function public.archive_debt_payment(uuid) from public;
revoke all on function public.archive_debt_payment(uuid) from anon;
grant execute on function public.archive_debt_payment(uuid) to authenticated;
