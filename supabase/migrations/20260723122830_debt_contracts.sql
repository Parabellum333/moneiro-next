-- Etapa 3C.3 — debt contracts, amortization inputs and variable-rate history.
-- New migration only. Reuses existing debt_details fields (initial_principal,
-- apr, start_date, maturity_date, scheduled_payment, payment_frequency,
-- interest_rate_type, interest_basis, next/last_payment_date) and adds only the
-- missing contract fields. The amortization schedule itself is never persisted —
-- it is generated deterministically from the contract, the rate history and the
-- real payments (Etapa 3C.2), so projections can never drift from reality.
--
-- Money is numeric; functions are SECURITY INVOKER, search_path='', EXECUTE only
-- for authenticated. No SECURITY DEFINER; RLS never disabled.

-- ===========================================================================
-- 1. Contract fields on debt_details (only the ones not already present).
--   Reused: original_principal=initial_principal, current_apr=apr,
--   contract_start_date=start_date, scheduled_maturity_date=maturity_date,
--   contractual_payment_amount=scheduled_payment, day_count_basis=interest_basis,
--   rate_type=interest_rate_type, contract_currency=account currency.
-- ===========================================================================
alter table public.debt_details
  add column first_payment_date date,
  add column original_term_installments int,
  add column remaining_installments int,
  add column amortization_method text,
  add column interest_calculation_method text,
  add column interest_only_installments int,
  add column balloon_amount numeric(20, 4),
  add column periodic_fee numeric(20, 4),
  add column prepayment_penalty_type text,
  add column prepayment_penalty_value numeric(20, 4),
  add column contract_status text not null default 'incomplete';

-- Extend the reused enums (drop + recreate the applied checks).
alter table public.debt_details drop constraint debt_details_payment_freq_valid;
alter table public.debt_details add constraint debt_details_payment_freq_valid check (
  payment_frequency is null
  or payment_frequency in ('weekly', 'biweekly', 'monthly', 'quarterly', 'annually'));

alter table public.debt_details drop constraint debt_details_rate_type_valid;
alter table public.debt_details add constraint debt_details_rate_type_valid check (
  interest_rate_type is null
  or interest_rate_type in ('fixed', 'variable', 'zero_interest'));

alter table public.debt_details
  add constraint debt_details_amort_method_valid check (
    amortization_method is null
    or amortization_method in ('annuity', 'equal_principal', 'interest_only', 'balloon', 'manual')),
  add constraint debt_details_calc_method_valid check (
    interest_calculation_method is null
    or interest_calculation_method in ('nominal_periodic', 'daily_actual')),
  add constraint debt_details_penalty_type_valid check (
    prepayment_penalty_type is null
    or prepayment_penalty_type in ('none', 'percent', 'fixed')),
  add constraint debt_details_contract_status_valid check (
    contract_status in ('incomplete', 'complete')),
  add constraint debt_details_orig_term_positive check (
    original_term_installments is null or original_term_installments > 0),
  add constraint debt_details_remaining_nonneg check (
    remaining_installments is null or remaining_installments >= 0),
  add constraint debt_details_interest_only_nonneg check (
    interest_only_installments is null or interest_only_installments >= 0),
  add constraint debt_details_interest_only_within_term check (
    interest_only_installments is null or original_term_installments is null
    or interest_only_installments <= original_term_installments),
  add constraint debt_details_balloon_nonneg check (
    balloon_amount is null or balloon_amount >= 0),
  add constraint debt_details_periodic_fee_nonneg check (
    periodic_fee is null or periodic_fee >= 0),
  add constraint debt_details_penalty_value_nonneg check (
    prepayment_penalty_value is null or prepayment_penalty_value >= 0),
  add constraint debt_details_first_payment_after_start check (
    first_payment_date is null or start_date is null or first_payment_date >= start_date);

-- Composite-unique target so debt_rate_periods can reference (id, household_id).
alter table public.debt_details
  add constraint debt_details_id_household_uk unique (id, household_id);

-- ===========================================================================
-- 2. Deterministic schedule advance for every supported frequency (was only
--   weekly/biweekly/monthly). Month/quarter/year steps clamp a long day to the
--   month's last day.
-- ===========================================================================
create or replace function public.advance_debt_due(p_date date, p_freq text)
  returns date language sql immutable set search_path = ''
as $$
  select case p_freq
    when 'weekly' then p_date + 7
    when 'biweekly' then p_date + 14
    when 'quarterly' then (p_date + interval '3 months')::date
    when 'annually' then (p_date + interval '1 year')::date
    else (p_date + interval '1 month')::date
  end;
$$;
revoke all on function public.advance_debt_due(date, text) from public;
revoke all on function public.advance_debt_due(date, text) from anon;
grant execute on function public.advance_debt_due(date, text) to authenticated;

-- ===========================================================================
-- 3. debt_rate_periods — variable-rate history (1 debt : N periods). History is
--   append-mostly; the same debt cannot have two rates with the same
--   effective_from.
-- ===========================================================================
create table public.debt_rate_periods (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  debt_detail_id uuid not null references public.debt_details (id) on delete cascade,
  effective_from date not null,
  annual_rate numeric(9, 6) not null check (annual_rate >= 0 and annual_rate <= 1000),
  source text not null default 'manual' check (source in ('contract', 'lender_notice', 'manual')),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  constraint debt_rate_periods_uk unique (debt_detail_id, effective_from),
  constraint debt_rate_periods_same_household
    foreign key (debt_detail_id, household_id) references public.debt_details (id, household_id)
);

create index debt_rate_periods_household_idx on public.debt_rate_periods (household_id);
create index debt_rate_periods_detail_household_idx
  on public.debt_rate_periods (debt_detail_id, household_id);

create trigger debt_rate_periods_forbid_household_change before update on public.debt_rate_periods
  for each row execute function public.forbid_household_change();

revoke all on table public.debt_rate_periods from anon, authenticated;
grant select, insert, update on table public.debt_rate_periods to authenticated;

alter table public.debt_rate_periods enable row level security;

create policy debt_rate_periods_select on public.debt_rate_periods for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = debt_rate_periods.household_id and m.user_id = (select auth.uid())));
create policy debt_rate_periods_insert on public.debt_rate_periods for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = debt_rate_periods.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy debt_rate_periods_update on public.debt_rate_periods for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = debt_rate_periods.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = debt_rate_periods.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- ===========================================================================
-- 4. save_debt_contract — atomically upserts the contract fields on debt_details
--   and its initial (contract) rate period. Never touches recorded payments or
--   transactions, so an APR change does not rewrite real history. Money crosses
--   as text -> numeric (exact).
-- ===========================================================================
create or replace function public.save_debt_contract(
  p_account_id uuid,
  p_creditor text default null,
  p_original_principal text default null,
  p_current_apr text default '0',
  p_rate_type text default null,
  p_interest_calculation_method text default null,
  p_day_count_basis text default null,
  p_amortization_method text default null,
  p_payment_frequency text default null,
  p_original_term_installments int default null,
  p_remaining_installments int default null,
  p_contract_start_date date default null,
  p_first_payment_date date default null,
  p_scheduled_maturity_date date default null,
  p_contractual_payment_amount text default null,
  p_periodic_fee text default null,
  p_interest_only_installments int default null,
  p_balloon_amount text default null,
  p_prepayment_penalty_type text default null,
  p_prepayment_penalty_value text default null,
  p_next_payment_date date default null,
  p_contract_status text default 'incomplete',
  p_initial_rate_effective_from date default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_acc public.accounts;
  v_detail_id uuid;
  v_eff date;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select * into v_acc from public.accounts where id = p_account_id;
  if v_acc.id is null then
    raise exception 'account not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_acc.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_acc.is_liability is distinct from true then
    raise exception 'a contract applies only to a liability account';
  end if;
  if p_original_term_installments is not null and p_original_term_installments <= 0 then
    raise exception 'the term must be a positive number of installments';
  end if;
  if p_first_payment_date is not null and p_contract_start_date is not null
     and p_first_payment_date < p_contract_start_date then
    raise exception 'the first payment cannot be before the contract start';
  end if;
  if p_interest_only_installments is not null and p_original_term_installments is not null
     and p_interest_only_installments > p_original_term_installments then
    raise exception 'interest-only installments cannot exceed the term';
  end if;

  insert into public.debt_details (
    household_id, account_id, creditor, initial_principal, apr, interest_rate_type,
    interest_calculation_method, interest_basis, amortization_method, payment_frequency,
    original_term_installments, remaining_installments, start_date, first_payment_date,
    maturity_date, scheduled_payment, periodic_fee, interest_only_installments,
    balloon_amount, prepayment_penalty_type, prepayment_penalty_value, next_payment_date,
    contract_status
  ) values (
    v_acc.household_id, p_account_id, p_creditor, p_original_principal::numeric(20, 4),
    coalesce(p_current_apr, '0')::numeric(9, 6), p_rate_type,
    p_interest_calculation_method, p_day_count_basis, p_amortization_method,
    p_payment_frequency, p_original_term_installments,
    coalesce(p_remaining_installments, p_original_term_installments), p_contract_start_date,
    p_first_payment_date, p_scheduled_maturity_date,
    p_contractual_payment_amount::numeric(20, 4), p_periodic_fee::numeric(20, 4),
    p_interest_only_installments, p_balloon_amount::numeric(20, 4),
    p_prepayment_penalty_type, p_prepayment_penalty_value::numeric(20, 4),
    coalesce(p_next_payment_date, p_first_payment_date),
    coalesce(p_contract_status, 'incomplete')
  )
  on conflict (account_id) do update set
    creditor = excluded.creditor,
    initial_principal = excluded.initial_principal,
    apr = excluded.apr,
    interest_rate_type = excluded.interest_rate_type,
    interest_calculation_method = excluded.interest_calculation_method,
    interest_basis = excluded.interest_basis,
    amortization_method = excluded.amortization_method,
    payment_frequency = excluded.payment_frequency,
    original_term_installments = excluded.original_term_installments,
    remaining_installments = excluded.remaining_installments,
    start_date = excluded.start_date,
    first_payment_date = excluded.first_payment_date,
    maturity_date = excluded.maturity_date,
    scheduled_payment = excluded.scheduled_payment,
    periodic_fee = excluded.periodic_fee,
    interest_only_installments = excluded.interest_only_installments,
    balloon_amount = excluded.balloon_amount,
    prepayment_penalty_type = excluded.prepayment_penalty_type,
    prepayment_penalty_value = excluded.prepayment_penalty_value,
    next_payment_date = excluded.next_payment_date,
    contract_status = excluded.contract_status
  returning id into v_detail_id;

  -- Initial (contract) rate period. Editing an existing effective_from updates
  -- that period; it never rewrites other historical periods.
  v_eff := coalesce(p_initial_rate_effective_from, p_contract_start_date, current_date);
  insert into public.debt_rate_periods (household_id, debt_detail_id, effective_from, annual_rate, source)
  values (v_acc.household_id, v_detail_id, v_eff, coalesce(p_current_apr, '0')::numeric(9, 6), 'contract')
  on conflict (debt_detail_id, effective_from) do update set
    annual_rate = excluded.annual_rate, source = excluded.source;

  return v_detail_id;
end;
$$;
revoke all on function public.save_debt_contract(
  uuid, text, text, text, text, text, text, text, text, int, int, date, date, date,
  text, text, int, text, text, text, date, text, date) from public;
revoke all on function public.save_debt_contract(
  uuid, text, text, text, text, text, text, text, text, int, int, date, date, date,
  text, text, int, text, text, text, date, text, date) from anon;
grant execute on function public.save_debt_contract(
  uuid, text, text, text, text, text, text, text, text, int, int, date, date, date,
  text, text, int, text, text, text, date, text, date) to authenticated;
