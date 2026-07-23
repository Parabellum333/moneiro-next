-- Etapa 3C.1 — Smart financial products. New migration only (does not modify
-- applied migrations).
--
-- What it adds:
--   * debt_details: the missing card & loan terms (utilization, min-payment
--     modes, promo APR, amortization, payment schedule).
--   * savings_details: 1:1 with a savings asset account (APY, compounding,
--     goal, planned contribution, term-deposit maturity, withdrawal notice).
--   * accounts.overdraft_limit: informational credit line for checking accounts
--     (never counted as spendable money — the balances view is unchanged).
--   * Atomic RPCs that create/update an account together with its product
--     details so the two never drift apart (rollback on failure).
--
-- Invariants preserved: money is numeric in the DB and crosses the RPC boundary
-- as text (cast to numeric) so no float/precision loss occurs. RLS + tenant
-- isolation intact. Every function is SECURITY INVOKER with a fixed empty
-- search_path; validation triggers are not directly callable; RPCs EXECUTE only
-- for authenticated. No SECURITY DEFINER; RLS is never disabled.

-- ===========================================================================
-- 1. accounts.overdraft_limit (checking only; informational, not spendable)
-- ===========================================================================
alter table public.accounts
  add column overdraft_limit numeric(20, 4);

alter table public.accounts
  add constraint accounts_overdraft_nonneg
  check (overdraft_limit is null or overdraft_limit >= 0);
alter table public.accounts
  add constraint accounts_overdraft_checking_only
  check (overdraft_limit is null or type = 'checking');

-- ===========================================================================
-- 2. Extend debt_details with the missing card & loan terms
-- ===========================================================================
alter table public.debt_details
  add column product_kind text,
  add column interest_rate_type text,
  add column term_months int,
  add column maturity_date date,
  add column scheduled_payment numeric(20, 4),
  add column payment_frequency text,
  add column next_payment_date date,
  add column credit_limit numeric(20, 4),
  add column annual_fee numeric(20, 4),
  add column min_payment_mode text,
  add column min_payment_percent numeric(9, 6),
  add column min_payment_floor numeric(20, 4),
  add column grace_period_days int,
  add column promo_apr numeric(9, 6),
  add column promo_end_date date,
  add column rate_reset_date date,
  add column allows_extra_payment boolean not null default true;

-- Value-domain checks (non-negative, sane ranges, coherent dates).
alter table public.debt_details
  add constraint debt_details_apr_range check (apr <= 1000),
  add constraint debt_details_product_kind_valid check (
    product_kind is null
    or product_kind in ('card', 'personal', 'mortgage', 'auto', 'student',
                         'credit_line', 'other')),
  add constraint debt_details_rate_type_valid check (
    interest_rate_type is null or interest_rate_type in ('fixed', 'variable')),
  add constraint debt_details_term_positive check (
    term_months is null or term_months > 0),
  add constraint debt_details_scheduled_nonneg check (
    scheduled_payment is null or scheduled_payment >= 0),
  add constraint debt_details_payment_freq_valid check (
    payment_frequency is null
    or payment_frequency in ('weekly', 'biweekly', 'monthly')),
  add constraint debt_details_credit_limit_positive check (
    credit_limit is null or credit_limit > 0),
  add constraint debt_details_annual_fee_nonneg check (
    annual_fee is null or annual_fee >= 0),
  add constraint debt_details_min_mode_valid check (
    min_payment_mode is null
    or min_payment_mode in ('fixed', 'percent', 'percent_or_floor')),
  add constraint debt_details_min_percent_range check (
    min_payment_percent is null
    or (min_payment_percent >= 0 and min_payment_percent <= 100)),
  add constraint debt_details_min_floor_nonneg check (
    min_payment_floor is null or min_payment_floor >= 0),
  add constraint debt_details_grace_range check (
    grace_period_days is null
    or (grace_period_days >= 0 and grace_period_days <= 90)),
  add constraint debt_details_promo_apr_range check (
    promo_apr is null or (promo_apr >= 0 and promo_apr <= 1000)),
  add constraint debt_details_maturity_after_start check (
    maturity_date is null or start_date is null or maturity_date >= start_date),
  add constraint debt_details_promo_after_start check (
    promo_end_date is null or start_date is null or promo_end_date >= start_date);

-- Enhanced account-shape validation: the linked account must be a liability,
-- card-only terms only apply to a card, and loan-only terms only apply to a
-- loan or (liability) other account. Replaces the body of the existing
-- BEFORE INSERT/UPDATE trigger function (the trigger itself is unchanged).
create or replace function public.check_debt_account()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_type text;
  v_is_liability boolean;
begin
  select type, is_liability into v_type, v_is_liability
  from public.accounts where id = new.account_id;

  if v_is_liability is distinct from true then
    raise exception 'debt_details.account_id must reference a liability account';
  end if;

  -- Card-only terms.
  if v_type <> 'card' and (
    new.credit_limit is not null or new.annual_fee is not null
    or new.min_payment_mode is not null or new.min_payment_percent is not null
    or new.min_payment_floor is not null or new.grace_period_days is not null
    or new.promo_apr is not null or new.promo_end_date is not null
    or new.product_kind = 'card'
  ) then
    raise exception 'card terms are only valid for a card account';
  end if;

  -- Loan-only terms (loan, or a liability "other" account).
  if v_type not in ('loan', 'other') and (
    new.term_months is not null or new.maturity_date is not null
    or new.scheduled_payment is not null or new.payment_frequency is not null
    or new.next_payment_date is not null or new.rate_reset_date is not null
    or new.product_kind in ('personal', 'mortgage', 'auto', 'student', 'credit_line')
  ) then
    raise exception 'loan terms are only valid for a loan account';
  end if;

  return new;
end;
$$;
revoke all on function public.check_debt_account() from public;
revoke all on function public.check_debt_account() from anon;
revoke all on function public.check_debt_account() from authenticated;

-- ===========================================================================
-- 3. savings_details (1:1 with an existing savings asset account)
-- ===========================================================================
create table public.savings_details (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  savings_kind text not null default 'flexible'
    check (savings_kind in ('flexible', 'term_deposit')),
  apy numeric(9, 6) not null default 0 check (apy >= 0 and apy <= 1000),
  compounding text not null default 'monthly'
    check (compounding in ('daily', 'monthly', 'quarterly', 'annually', 'none')),
  start_date date,
  maturity_date date,
  goal_amount numeric(20, 4) check (goal_amount is null or goal_amount >= 0),
  goal_date date,
  planned_contribution numeric(20, 4)
    check (planned_contribution is null or planned_contribution >= 0),
  contribution_frequency text check (
    contribution_frequency is null
    or contribution_frequency in ('weekly', 'biweekly', 'monthly')),
  notice_period_days int check (
    notice_period_days is null
    or (notice_period_days >= 0 and notice_period_days <= 3650)),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint savings_details_account_uk unique (account_id),
  constraint savings_details_account_same_household
    foreign key (account_id, household_id)
    references public.accounts (id, household_id),
  constraint savings_details_maturity_after_start
    check (maturity_date is null or start_date is null or maturity_date >= start_date),
  constraint savings_details_goal_after_start
    check (goal_date is null or start_date is null or goal_date >= start_date),
  -- A term deposit needs a maturity date; flexible savings must not carry one.
  constraint savings_details_term_shape check (
    (savings_kind = 'term_deposit' and maturity_date is not null)
    or (savings_kind = 'flexible' and maturity_date is null))
);

-- The linked account must be a savings asset (currency is the account's, so it
-- is never duplicated here and cannot mismatch).
create or replace function public.check_savings_account()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_type text;
  v_is_liability boolean;
begin
  select type, is_liability into v_type, v_is_liability
  from public.accounts where id = new.account_id;
  if v_type is distinct from 'savings' or v_is_liability is distinct from false then
    raise exception 'savings_details.account_id must reference a savings asset account';
  end if;
  return new;
end;
$$;
revoke all on function public.check_savings_account() from public;
revoke all on function public.check_savings_account() from anon;
revoke all on function public.check_savings_account() from authenticated;
create trigger savings_details_check_account
  before insert or update on public.savings_details
  for each row execute function public.check_savings_account();

create trigger savings_details_set_updated_at before update on public.savings_details
  for each row execute function public.set_updated_at();
create trigger savings_details_forbid_household_change before update on public.savings_details
  for each row execute function public.forbid_household_change();

create index savings_details_household_idx on public.savings_details (household_id);
create index savings_details_account_household_idx
  on public.savings_details (account_id, household_id);

-- ===========================================================================
-- 4. Data API grants — anon none; authenticated select/insert/update (no DELETE)
-- ===========================================================================
revoke all on table public.savings_details from anon, authenticated;
grant select, insert, update on table public.savings_details to authenticated;

-- ===========================================================================
-- 5. RLS — member reads; owner/admin/member write; viewer read-only
-- ===========================================================================
alter table public.savings_details enable row level security;

create policy savings_details_select on public.savings_details for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = savings_details.household_id and m.user_id = (select auth.uid())));
create policy savings_details_insert on public.savings_details for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = savings_details.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy savings_details_update on public.savings_details for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = savings_details.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = savings_details.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- ===========================================================================
-- 6. Atomic create RPC — liability account + debt_details in one transaction.
--   Money crosses as text -> numeric (exact). The owed balance is entered as a
--   positive magnitude and stored with the correct negative sign. Membership is
--   checked explicitly for a clear error; the inserts still pass RLS. Any
--   failure (bad shape, wrong household) rolls the whole function back, so an
--   account is never left without its details.
-- ===========================================================================
create or replace function public.create_account_with_debt(
  p_household_id uuid,
  p_name text,
  p_type text,
  p_currency text,
  p_current_balance text,
  p_institution text default null,
  p_include_in_net_worth boolean default true,
  p_product_kind text default null,
  p_creditor text default null,
  p_apr text default '0',
  p_interest_rate_type text default null,
  p_initial_principal text default null,
  p_term_months int default null,
  p_maturity_date date default null,
  p_scheduled_payment text default null,
  p_payment_frequency text default null,
  p_next_payment_date date default null,
  p_min_payment text default null,
  p_min_payment_mode text default null,
  p_min_payment_percent text default null,
  p_min_payment_floor text default null,
  p_due_day int default null,
  p_statement_day int default null,
  p_credit_limit text default null,
  p_annual_fee text default null,
  p_grace_period_days int default null,
  p_promo_apr text default null,
  p_promo_end_date date default null,
  p_rate_reset_date date default null,
  p_allows_extra_payment boolean default true,
  p_start_date date default null,
  p_strategy text default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if p_type not in ('card', 'loan', 'other') then
    raise exception 'a debt account must be card, loan or other';
  end if;

  insert into public.accounts (
    household_id, name, type, currency, initial_balance, institution,
    include_in_net_worth, is_liability
  ) values (
    p_household_id, p_name, p_type, p_currency,
    -abs(p_current_balance::numeric(20, 4)), p_institution,
    p_include_in_net_worth, true
  ) returning id into v_account;

  insert into public.debt_details (
    household_id, account_id, product_kind, creditor, apr, interest_rate_type,
    initial_principal, term_months, maturity_date, scheduled_payment,
    payment_frequency, next_payment_date, min_payment, min_payment_mode,
    min_payment_percent, min_payment_floor, due_day, statement_day,
    credit_limit, annual_fee, grace_period_days, promo_apr, promo_end_date,
    rate_reset_date, allows_extra_payment, start_date, strategy
  ) values (
    p_household_id, v_account, p_product_kind, p_creditor,
    p_apr::numeric(9, 6), p_interest_rate_type,
    p_initial_principal::numeric(20, 4), p_term_months, p_maturity_date,
    p_scheduled_payment::numeric(20, 4), p_payment_frequency, p_next_payment_date,
    p_min_payment::numeric(20, 4), p_min_payment_mode,
    p_min_payment_percent::numeric(9, 6), p_min_payment_floor::numeric(20, 4),
    p_due_day, p_statement_day, p_credit_limit::numeric(20, 4),
    p_annual_fee::numeric(20, 4), p_grace_period_days,
    p_promo_apr::numeric(9, 6), p_promo_end_date, p_rate_reset_date,
    p_allows_extra_payment, p_start_date, p_strategy
  );

  return v_account;
end;
$$;
revoke all on function public.create_account_with_debt(
  uuid, text, text, text, text, text, boolean, text, text, text, text, text,
  int, date, text, text, date, text, text, text, text, int, int, text, text,
  int, text, date, date, boolean, date, text) from public;
revoke all on function public.create_account_with_debt(
  uuid, text, text, text, text, text, boolean, text, text, text, text, text,
  int, date, text, text, date, text, text, text, text, int, int, text, text,
  int, text, date, date, boolean, date, text) from anon;
grant execute on function public.create_account_with_debt(
  uuid, text, text, text, text, text, boolean, text, text, text, text, text,
  int, date, text, text, date, text, text, text, text, int, int, text, text,
  int, text, date, date, boolean, date, text) to authenticated;

-- ===========================================================================
-- 7. Atomic create RPC — savings asset account + savings_details.
-- ===========================================================================
create or replace function public.create_account_with_savings(
  p_household_id uuid,
  p_name text,
  p_currency text,
  p_current_balance text,
  p_institution text default null,
  p_include_in_net_worth boolean default true,
  p_available_for_spending boolean default false,
  p_savings_kind text default 'flexible',
  p_apy text default '0',
  p_compounding text default 'monthly',
  p_start_date date default null,
  p_maturity_date date default null,
  p_goal_amount text default null,
  p_goal_date date default null,
  p_planned_contribution text default null,
  p_contribution_frequency text default null,
  p_notice_period_days int default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;

  insert into public.accounts (
    household_id, name, type, currency, initial_balance, institution,
    include_in_net_worth, is_liability, available_for_spending
  ) values (
    p_household_id, p_name, 'savings', p_currency,
    abs(p_current_balance::numeric(20, 4)), p_institution,
    p_include_in_net_worth, false, p_available_for_spending
  ) returning id into v_account;

  insert into public.savings_details (
    household_id, account_id, savings_kind, apy, compounding, start_date,
    maturity_date, goal_amount, goal_date, planned_contribution,
    contribution_frequency, notice_period_days
  ) values (
    p_household_id, v_account, p_savings_kind, p_apy::numeric(9, 6),
    p_compounding, p_start_date, p_maturity_date,
    p_goal_amount::numeric(20, 4), p_goal_date,
    p_planned_contribution::numeric(20, 4), p_contribution_frequency,
    p_notice_period_days
  );

  return v_account;
end;
$$;
revoke all on function public.create_account_with_savings(
  uuid, text, text, text, text, boolean, boolean, text, text, text, date, date,
  text, date, text, text, int) from public;
revoke all on function public.create_account_with_savings(
  uuid, text, text, text, text, boolean, boolean, text, text, text, date, date,
  text, date, text, text, int) from anon;
grant execute on function public.create_account_with_savings(
  uuid, text, text, text, text, boolean, boolean, text, text, text, date, date,
  text, date, text, text, int) to authenticated;

-- ===========================================================================
-- 8. Atomic edit RPC — debt terms. Updates the account's editable fields and
--   upserts its debt_details in one transaction. Never touches initial_balance,
--   currency, type or any transaction, so history stays intact.
-- ===========================================================================
create or replace function public.update_account_with_debt(
  p_account_id uuid,
  p_name text,
  p_institution text default null,
  p_include_in_net_worth boolean default true,
  p_product_kind text default null,
  p_creditor text default null,
  p_apr text default '0',
  p_interest_rate_type text default null,
  p_initial_principal text default null,
  p_term_months int default null,
  p_maturity_date date default null,
  p_scheduled_payment text default null,
  p_payment_frequency text default null,
  p_next_payment_date date default null,
  p_min_payment text default null,
  p_min_payment_mode text default null,
  p_min_payment_percent text default null,
  p_min_payment_floor text default null,
  p_due_day int default null,
  p_statement_day int default null,
  p_credit_limit text default null,
  p_annual_fee text default null,
  p_grace_period_days int default null,
  p_promo_apr text default null,
  p_promo_end_date date default null,
  p_rate_reset_date date default null,
  p_allows_extra_payment boolean default true,
  p_start_date date default null,
  p_strategy text default null
) returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select household_id into v_household from public.accounts where id = p_account_id;
  if v_household is null then
    raise exception 'account not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_household and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;

  update public.accounts
  set name = p_name, institution = p_institution,
      include_in_net_worth = p_include_in_net_worth
  where id = p_account_id;

  insert into public.debt_details (
    household_id, account_id, product_kind, creditor, apr, interest_rate_type,
    initial_principal, term_months, maturity_date, scheduled_payment,
    payment_frequency, next_payment_date, min_payment, min_payment_mode,
    min_payment_percent, min_payment_floor, due_day, statement_day,
    credit_limit, annual_fee, grace_period_days, promo_apr, promo_end_date,
    rate_reset_date, allows_extra_payment, start_date, strategy
  ) values (
    v_household, p_account_id, p_product_kind, p_creditor,
    p_apr::numeric(9, 6), p_interest_rate_type,
    p_initial_principal::numeric(20, 4), p_term_months, p_maturity_date,
    p_scheduled_payment::numeric(20, 4), p_payment_frequency, p_next_payment_date,
    p_min_payment::numeric(20, 4), p_min_payment_mode,
    p_min_payment_percent::numeric(9, 6), p_min_payment_floor::numeric(20, 4),
    p_due_day, p_statement_day, p_credit_limit::numeric(20, 4),
    p_annual_fee::numeric(20, 4), p_grace_period_days,
    p_promo_apr::numeric(9, 6), p_promo_end_date, p_rate_reset_date,
    p_allows_extra_payment, p_start_date, p_strategy
  )
  on conflict (account_id) do update set
    product_kind = excluded.product_kind,
    creditor = excluded.creditor,
    apr = excluded.apr,
    interest_rate_type = excluded.interest_rate_type,
    initial_principal = excluded.initial_principal,
    term_months = excluded.term_months,
    maturity_date = excluded.maturity_date,
    scheduled_payment = excluded.scheduled_payment,
    payment_frequency = excluded.payment_frequency,
    next_payment_date = excluded.next_payment_date,
    min_payment = excluded.min_payment,
    min_payment_mode = excluded.min_payment_mode,
    min_payment_percent = excluded.min_payment_percent,
    min_payment_floor = excluded.min_payment_floor,
    due_day = excluded.due_day,
    statement_day = excluded.statement_day,
    credit_limit = excluded.credit_limit,
    annual_fee = excluded.annual_fee,
    grace_period_days = excluded.grace_period_days,
    promo_apr = excluded.promo_apr,
    promo_end_date = excluded.promo_end_date,
    rate_reset_date = excluded.rate_reset_date,
    allows_extra_payment = excluded.allows_extra_payment,
    start_date = excluded.start_date,
    strategy = excluded.strategy;
end;
$$;
revoke all on function public.update_account_with_debt(
  uuid, text, text, boolean, text, text, text, text, text, int, date, text,
  text, date, text, text, text, text, int, int, text, text, int, text, date,
  date, boolean, date, text) from public;
revoke all on function public.update_account_with_debt(
  uuid, text, text, boolean, text, text, text, text, text, int, date, text,
  text, date, text, text, text, text, int, int, text, text, int, text, date,
  date, boolean, date, text) from anon;
grant execute on function public.update_account_with_debt(
  uuid, text, text, boolean, text, text, text, text, text, int, date, text,
  text, date, text, text, text, text, int, int, text, text, int, text, date,
  date, boolean, date, text) to authenticated;

-- ===========================================================================
-- 9. Atomic edit RPC — savings terms (same guarantees as debt edit).
-- ===========================================================================
create or replace function public.update_account_with_savings(
  p_account_id uuid,
  p_name text,
  p_institution text default null,
  p_include_in_net_worth boolean default true,
  p_available_for_spending boolean default false,
  p_savings_kind text default 'flexible',
  p_apy text default '0',
  p_compounding text default 'monthly',
  p_start_date date default null,
  p_maturity_date date default null,
  p_goal_amount text default null,
  p_goal_date date default null,
  p_planned_contribution text default null,
  p_contribution_frequency text default null,
  p_notice_period_days int default null
) returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select household_id into v_household from public.accounts where id = p_account_id;
  if v_household is null then
    raise exception 'account not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_household and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;

  update public.accounts
  set name = p_name, institution = p_institution,
      include_in_net_worth = p_include_in_net_worth,
      available_for_spending = p_available_for_spending
  where id = p_account_id;

  insert into public.savings_details (
    household_id, account_id, savings_kind, apy, compounding, start_date,
    maturity_date, goal_amount, goal_date, planned_contribution,
    contribution_frequency, notice_period_days
  ) values (
    v_household, p_account_id, p_savings_kind, p_apy::numeric(9, 6),
    p_compounding, p_start_date, p_maturity_date,
    p_goal_amount::numeric(20, 4), p_goal_date,
    p_planned_contribution::numeric(20, 4), p_contribution_frequency,
    p_notice_period_days
  )
  on conflict (account_id) do update set
    savings_kind = excluded.savings_kind,
    apy = excluded.apy,
    compounding = excluded.compounding,
    start_date = excluded.start_date,
    maturity_date = excluded.maturity_date,
    goal_amount = excluded.goal_amount,
    goal_date = excluded.goal_date,
    planned_contribution = excluded.planned_contribution,
    contribution_frequency = excluded.contribution_frequency,
    notice_period_days = excluded.notice_period_days;
end;
$$;
revoke all on function public.update_account_with_savings(
  uuid, text, text, boolean, boolean, text, text, text, date, date, text, date,
  text, text, int) from public;
revoke all on function public.update_account_with_savings(
  uuid, text, text, boolean, boolean, text, text, text, date, date, text, date,
  text, text, int) from anon;
grant execute on function public.update_account_with_savings(
  uuid, text, text, boolean, boolean, text, text, text, date, date, text, date,
  text, text, int) to authenticated;

-- ===========================================================================
-- 10. Expose overdraft_limit on the balances view (unchanged math). Overdraft
--   is a credit line, never spendable money, so `balance` is not affected.
-- ===========================================================================
create or replace view public.account_balances
  with (security_invoker = on) as
select
  a.id as account_id,
  a.household_id,
  a.currency,
  a.is_liability,
  a.include_in_net_worth,
  (a.initial_balance + coalesce(sum(
    case
      when t.type = 'income' then t.amount
      when t.type = 'adjustment' then t.amount
      when t.type = 'expense' then -t.amount
      when t.type = 'transfer' and t.account_id = a.id then -t.amount
      when t.type = 'transfer' and t.to_account_id = a.id then t.to_amount
      else 0
    end
  ), 0))::numeric(20, 4) as balance,
  a.available_for_spending,
  a.overdraft_limit
from public.accounts a
left join public.transactions t
  on (t.account_id = a.id or t.to_account_id = a.id)
  and t.is_archived = false
group by a.id, a.household_id, a.currency, a.is_liability,
         a.include_in_net_worth, a.initial_balance, a.available_for_spending,
         a.overdraft_limit;

revoke all on public.account_balances from anon;
revoke all on public.account_balances from authenticated;
grant select on public.account_balances to authenticated;

-- ===========================================================================
-- Future work (documented, not implemented here — Etapa 3C.2): splitting a debt
-- payment into principal / interest / fee. Until then the app must not present a
-- plain transfer as a correct payoff for an interest-bearing loan.
-- ===========================================================================
