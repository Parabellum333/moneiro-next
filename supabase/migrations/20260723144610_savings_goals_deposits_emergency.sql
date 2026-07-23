-- Etapa 3C.4 — savings, deposits, emergency fund and financial goals.
-- New migration only (never edits an applied one).
--
-- Accounting principle: a goal is NOT an account and never creates money. Money
-- lives only in accounts and transactions. Goals only mark the destination or
-- the reservation of money that already exists. Projected interest is an
-- ESTIMATE; it becomes real income only when the user records that the bank paid
-- it (a real transaction).
--
-- Money is numeric in the DB and crosses every RPC boundary as text -> numeric
-- (exact, no float). Progress is DERIVED (views / real balances), never a
-- duplicated stored balance. Every function is SECURITY INVOKER with a fixed
-- empty search_path; sensitive event tables are written only through the RPCs
-- (a guard trigger rejects direct writes). RLS on every new table; no DELETE
-- from the browser; no SECURITY DEFINER; RLS never disabled.

-- ===========================================================================
-- 1. Extend savings_details with the missing product terms (reuses existing
--   columns: apy = the annual rate value, compounding, planned_contribution =
--   periodic contribution, contribution_frequency, start_date, maturity_date,
--   notice_period_days). Only genuinely-new fields are added here.
-- ===========================================================================
alter table public.savings_details
  add column product_type text not null default 'savings_account',
  add column rate_type text not null default 'fixed',
  add column rate_kind text not null default 'APY',
  add column interest_method text not null default 'compound',
  add column interest_payout_frequency text,
  add column term_months int,
  add column auto_renewal boolean not null default false,
  add column early_withdrawal_penalty_type text not null default 'none',
  add column early_withdrawal_penalty_value numeric(20, 4),
  add column withholding_tax_rate numeric(9, 6),
  add column contract_status text not null default 'incomplete';

-- Allow 'at_maturity' as a compounding option (a term deposit paying only at the
-- end). The existing values (daily/monthly/quarterly/annually/none) stay valid.
alter table public.savings_details drop constraint savings_details_compounding_check;
alter table public.savings_details add constraint savings_details_compounding_check check (
  compounding in ('daily', 'monthly', 'quarterly', 'annually', 'at_maturity', 'none'));

alter table public.savings_details
  add constraint savings_details_product_type_valid check (
    product_type in ('savings_account', 'term_deposit', 'emergency_fund',
                     'cash_reserve', 'other')),
  add constraint savings_details_rate_type_valid check (
    rate_type in ('fixed', 'variable', 'zero_interest')),
  add constraint savings_details_rate_kind_valid check (rate_kind in ('APR', 'APY')),
  add constraint savings_details_interest_method_valid check (
    interest_method in ('simple', 'compound')),
  add constraint savings_details_payout_freq_valid check (
    interest_payout_frequency is null
    or interest_payout_frequency in ('monthly', 'quarterly', 'annually', 'at_maturity')),
  add constraint savings_details_term_positive check (
    term_months is null or term_months > 0),
  add constraint savings_details_penalty_type_valid check (
    early_withdrawal_penalty_type in ('none', 'fixed', 'percentage')),
  add constraint savings_details_penalty_value_nonneg check (
    early_withdrawal_penalty_value is null or early_withdrawal_penalty_value >= 0),
  add constraint savings_details_withholding_range check (
    withholding_tax_rate is null
    or (withholding_tax_rate >= 0 and withholding_tax_rate <= 100)),
  add constraint savings_details_contract_status_valid check (
    contract_status in ('incomplete', 'complete'));

-- Composite-unique target so savings_rate_periods can reference (id, household_id).
alter table public.savings_details
  add constraint savings_details_id_household_uk unique (id, household_id);

-- ===========================================================================
-- 2. categories.is_essential — used by the emergency-fund estimate. User-set;
--   a sensible default is seeded, and the three system categories for real
--   savings interest / withholding tax / bank fees are added to the bootstrap.
-- ===========================================================================
alter table public.categories
  add column is_essential boolean not null default false;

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

  insert into public.categories (household_id, key, kind, is_default, is_essential)
  select v_household, d.key, d.kind, true, d.essential
  from (values
    ('salary', 'income', false), ('business', 'income', false),
    ('gifts', 'income', false), ('other_income', 'income', false),
    ('savings_interest', 'income', false),
    ('groceries', 'expense', true), ('dining', 'expense', false),
    ('transport', 'expense', true), ('housing', 'expense', true),
    ('utilities', 'expense', true), ('health', 'expense', true),
    ('shopping', 'expense', false), ('entertainment', 'expense', false),
    ('education', 'expense', false), ('travel', 'expense', false),
    ('fees', 'expense', false), ('other_expense', 'expense', false),
    ('debt_interest', 'expense', false), ('debt_fees', 'expense', false),
    ('withholding_tax', 'expense', false), ('bank_fees', 'expense', false)
  ) as d(key, kind, essential)
  on conflict (household_id, key) where key is not null do nothing;

  return v_household;
end;
$$;
revoke all on function public.ensure_personal_setup() from public;
revoke all on function public.ensure_personal_setup() from anon;
grant execute on function public.ensure_personal_setup() to authenticated;

-- Backfill the three system categories for every existing household.
insert into public.categories (household_id, key, kind, is_default)
select h.id, v.key, v.kind, true
from public.households h
cross join (values
  ('savings_interest', 'income'),
  ('withholding_tax', 'expense'),
  ('bank_fees', 'expense')) as v(key, kind)
on conflict (household_id, key) where key is not null do nothing;

-- ===========================================================================
-- 3. savings_goals — a destination/reservation of existing money. Never holds
--   money; progress is derived. A dedicated account may back at most one active
--   goal (partial unique). goal currency = account currency (checked below).
-- ===========================================================================
create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  goal_type text not null check (goal_type in (
    'emergency_fund', 'home', 'vehicle', 'travel', 'education', 'family',
    'major_purchase', 'retirement', 'business', 'other')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  target_amount numeric(20, 4) not null check (target_amount >= 0),
  target_date date,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  funding_mode text not null check (funding_mode in ('dedicated_account', 'virtual_reserve')),
  linked_account_id uuid references public.accounts (id) on delete set null,
  status text not null default 'active'
    check (status in ('active', 'paused', 'completed', 'archived')),
  include_in_safe_to_spend boolean not null default true,
  -- Emergency-fund inputs (a goal_type='emergency_fund' may store the chosen
  -- months of cover it was based on).
  emergency_months int check (emergency_months is null or (emergency_months between 1 and 60)),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint savings_goals_funding_shape check (
    (funding_mode = 'dedicated_account' and linked_account_id is not null)
    or (funding_mode = 'virtual_reserve' and linked_account_id is null)),
  constraint savings_goals_id_household_uk unique (id, household_id),
  constraint savings_goals_linked_same_household
    foreign key (linked_account_id, household_id) references public.accounts (id, household_id)
);

-- At most one ACTIVE dedicated goal per linked account (no double progress).
create unique index savings_goals_one_active_dedicated
  on public.savings_goals (linked_account_id)
  where funding_mode = 'dedicated_account' and status = 'active'
    and linked_account_id is not null;

create index savings_goals_household_idx on public.savings_goals (household_id);
create index savings_goals_linked_account_idx
  on public.savings_goals (linked_account_id, household_id);

-- The linked (dedicated) account must be a non-archived ASSET in the same
-- currency as the goal. A liability can never fund a goal.
create or replace function public.check_savings_goal()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_type text;
  v_is_liability boolean;
  v_archived boolean;
  v_currency text;
begin
  if new.linked_account_id is not null then
    select type, is_liability, is_archived, currency
      into v_type, v_is_liability, v_archived, v_currency
    from public.accounts where id = new.linked_account_id;
    if v_is_liability is distinct from false then
      raise exception 'a liability account cannot fund a goal';
    end if;
    if v_archived is distinct from false then
      raise exception 'the linked account must be active';
    end if;
    if v_currency is distinct from new.currency then
      raise exception 'the goal currency must match the linked account currency';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.check_savings_goal() from public;
revoke all on function public.check_savings_goal() from anon;
revoke all on function public.check_savings_goal() from authenticated;
create trigger savings_goals_check_account
  before insert or update on public.savings_goals
  for each row execute function public.check_savings_goal();
create trigger savings_goals_set_updated_at before update on public.savings_goals
  for each row execute function public.set_updated_at();
create trigger savings_goals_forbid_household_change before update on public.savings_goals
  for each row execute function public.forbid_household_change();

-- ===========================================================================
-- 4. goal_reserve_events — the virtual-reserve ledger. Reserved progress is
--   DERIVED from non-archived events; there is no stored "goal balance".
--   Signed value: reserve = +amount, release = -amount, adjustment = +amount
--   (amount itself is signed for an adjustment). Written only through the RPCs.
-- ===========================================================================
create table public.goal_reserve_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  goal_id uuid not null references public.savings_goals (id) on delete restrict,
  account_id uuid not null references public.accounts (id) on delete restrict,
  event_type text not null check (event_type in ('reserve', 'release', 'adjustment')),
  amount numeric(20, 4) not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  occurred_at date not null,
  client_request_id uuid not null,
  note text check (note is null or char_length(note) <= 500),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  constraint goal_reserve_events_amount_shape check (
    (event_type in ('reserve', 'release') and amount > 0)
    or (event_type = 'adjustment' and amount <> 0)),
  constraint goal_reserve_events_client_request_uk unique (client_request_id),
  constraint goal_reserve_events_goal_same_household
    foreign key (goal_id, household_id) references public.savings_goals (id, household_id),
  constraint goal_reserve_events_account_same_household
    foreign key (account_id, household_id) references public.accounts (id, household_id)
);

create index goal_reserve_events_household_idx on public.goal_reserve_events (household_id);
create index goal_reserve_events_goal_idx on public.goal_reserve_events (goal_id, household_id);
create index goal_reserve_events_account_idx on public.goal_reserve_events (account_id, household_id);

-- ===========================================================================
-- 5. savings_rate_periods — variable-rate history for a savings product. New
--   rates affect only future estimates; recorded interest is never recomputed.
-- ===========================================================================
create table public.savings_rate_periods (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  savings_detail_id uuid not null references public.savings_details (id) on delete cascade,
  effective_from date not null,
  annual_rate numeric(9, 6) not null check (annual_rate >= 0 and annual_rate <= 1000),
  source text not null default 'manual' check (source in ('contract', 'bank_notice', 'manual')),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  constraint savings_rate_periods_uk unique (savings_detail_id, effective_from),
  constraint savings_rate_periods_same_household
    foreign key (savings_detail_id, household_id) references public.savings_details (id, household_id)
);
create index savings_rate_periods_household_idx on public.savings_rate_periods (household_id);
create index savings_rate_periods_detail_idx
  on public.savings_rate_periods (savings_detail_id, household_id);

-- ===========================================================================
-- 6. savings_interest_events — links the component transactions of one real
--   interest payment: gross income, withholding-tax expense, fee expense.
--   net = gross - withholding - fee. Written only through the RPCs.
-- ===========================================================================
create table public.savings_interest_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  savings_account_id uuid not null references public.accounts (id) on delete restrict,
  event_date date not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  gross_amount numeric(20, 4) not null check (gross_amount > 0),
  withholding_amount numeric(20, 4) not null default 0 check (withholding_amount >= 0),
  fee_amount numeric(20, 4) not null default 0 check (fee_amount >= 0),
  net_amount numeric(20, 4) not null check (net_amount >= 0),
  income_transaction_id uuid not null references public.transactions (id) on delete restrict,
  withholding_transaction_id uuid references public.transactions (id) on delete restrict,
  fee_transaction_id uuid references public.transactions (id) on delete restrict,
  client_request_id uuid not null,
  note text check (note is null or char_length(note) <= 500),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint savings_interest_net_split check (
    net_amount = gross_amount - withholding_amount - fee_amount),
  constraint savings_interest_client_request_uk unique (client_request_id),
  constraint savings_interest_account_same_household
    foreign key (savings_account_id, household_id) references public.accounts (id, household_id),
  constraint savings_interest_income_txn_same_household
    foreign key (income_transaction_id, household_id) references public.transactions (id, household_id)
);
create index savings_interest_household_idx on public.savings_interest_events (household_id);
create index savings_interest_account_idx on public.savings_interest_events (savings_account_id, household_id);
create index savings_interest_income_txn_idx on public.savings_interest_events (income_transaction_id, household_id);

create trigger savings_interest_set_updated_at before update on public.savings_interest_events
  for each row execute function public.set_updated_at();
create trigger savings_interest_forbid_household_change before update on public.savings_interest_events
  for each row execute function public.forbid_household_change();
create trigger goal_reserve_events_forbid_household_change before update on public.goal_reserve_events
  for each row execute function public.forbid_household_change();

-- ===========================================================================
-- 7. Write guard for the two event tables — writable only from the RPCs, which
--   set a transaction-local marker first. A direct PostgREST write is rejected.
-- ===========================================================================
create or replace function public.guard_savings_rpc_only()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_setting('app.savings_ctx', true) is distinct from 'on' then
    raise exception 'this table is written only through the savings RPCs';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_savings_rpc_only() from public;
revoke all on function public.guard_savings_rpc_only() from anon;
revoke all on function public.guard_savings_rpc_only() from authenticated;
create trigger goal_reserve_events_rpc_only
  before insert or update on public.goal_reserve_events
  for each row execute function public.guard_savings_rpc_only();
create trigger savings_interest_events_rpc_only
  before insert or update on public.savings_interest_events
  for each row execute function public.guard_savings_rpc_only();

-- ===========================================================================
-- 8. Data API grants — anon none; authenticated select/insert/update (no DELETE).
--   The event tables additionally restrict writes to the RPCs via the guard.
-- ===========================================================================
revoke all on table public.savings_goals from anon, authenticated;
revoke all on table public.goal_reserve_events from anon, authenticated;
revoke all on table public.savings_rate_periods from anon, authenticated;
revoke all on table public.savings_interest_events from anon, authenticated;
grant select, insert, update on table public.savings_goals to authenticated;
grant select, insert, update on table public.goal_reserve_events to authenticated;
grant select, insert, update on table public.savings_rate_periods to authenticated;
grant select, insert, update on table public.savings_interest_events to authenticated;

-- ===========================================================================
-- 9. RLS — member reads; owner/admin/member write; viewer read-only.
-- ===========================================================================
alter table public.savings_goals enable row level security;
alter table public.goal_reserve_events enable row level security;
alter table public.savings_rate_periods enable row level security;
alter table public.savings_interest_events enable row level security;

create policy savings_goals_select on public.savings_goals for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = savings_goals.household_id and m.user_id = (select auth.uid())));
create policy savings_goals_insert on public.savings_goals for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = savings_goals.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy savings_goals_update on public.savings_goals for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = savings_goals.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = savings_goals.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

create policy goal_reserve_events_select on public.goal_reserve_events for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = goal_reserve_events.household_id and m.user_id = (select auth.uid())));
create policy goal_reserve_events_insert on public.goal_reserve_events for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = goal_reserve_events.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy goal_reserve_events_update on public.goal_reserve_events for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = goal_reserve_events.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = goal_reserve_events.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

create policy savings_rate_periods_select on public.savings_rate_periods for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = savings_rate_periods.household_id and m.user_id = (select auth.uid())));
create policy savings_rate_periods_insert on public.savings_rate_periods for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = savings_rate_periods.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy savings_rate_periods_update on public.savings_rate_periods for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = savings_rate_periods.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = savings_rate_periods.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

create policy savings_interest_events_select on public.savings_interest_events for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = savings_interest_events.household_id and m.user_id = (select auth.uid())));
create policy savings_interest_events_insert on public.savings_interest_events for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = savings_interest_events.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy savings_interest_events_update on public.savings_interest_events for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = savings_interest_events.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = savings_interest_events.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- ===========================================================================
-- 10. Derived views (security_invoker = on so the caller's RLS applies).
--   Reserved totals per account (for coverage/safe-to-spend) and per goal
--   (for virtual progress). Signed: reserve +, release -, adjustment signed.
-- ===========================================================================
create view public.account_reserved_totals
  with (security_invoker = on) as
select
  e.account_id,
  e.household_id,
  coalesce(sum(case e.event_type
    when 'reserve' then e.amount
    when 'release' then -e.amount
    else e.amount end), 0)::numeric(20, 4) as reserved
from public.goal_reserve_events e
where e.is_archived = false
group by e.account_id, e.household_id;

create view public.goal_reserved_totals
  with (security_invoker = on) as
select
  e.goal_id,
  e.household_id,
  coalesce(sum(case e.event_type
    when 'reserve' then e.amount
    when 'release' then -e.amount
    else e.amount end), 0)::numeric(20, 4) as reserved
from public.goal_reserve_events e
where e.is_archived = false
group by e.goal_id, e.household_id;

revoke all on public.account_reserved_totals from anon, authenticated;
revoke all on public.goal_reserved_totals from anon, authenticated;
grant select on public.account_reserved_totals to authenticated;
grant select on public.goal_reserved_totals to authenticated;

-- ===========================================================================
-- 11. save_savings_goal — create/update a goal atomically. When a goal is
--   dedicated, its linked account is marked not spendable (available_for_spending
--   = false) so its balance is never double-counted. Unlinking never re-enables
--   spendability automatically (left to an explicit user action).
-- ===========================================================================
create or replace function public.save_savings_goal(
  p_goal_id uuid,
  p_title text,
  p_goal_type text,
  p_currency text,
  p_target_amount text,
  p_funding_mode text,
  p_priority text default 'medium',
  p_target_date date default null,
  p_linked_account_id uuid default null,
  p_include_in_safe_to_spend boolean default true,
  p_emergency_months int default null,
  p_status text default 'active',
  p_note text default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household uuid;
  v_acc public.accounts;
  v_goal uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  -- Resolve the household from the goal (update) or the linked account (create).
  if p_goal_id is not null then
    select household_id into v_household from public.savings_goals where id = p_goal_id;
    if v_household is null then
      raise exception 'goal not found';
    end if;
  elsif p_linked_account_id is not null then
    select household_id into v_household from public.accounts where id = p_linked_account_id;
    if v_household is null then
      raise exception 'account not found';
    end if;
  else
    raise exception 'a household could not be resolved (provide a goal or an account)';
  end if;

  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_household and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;

  if p_funding_mode = 'dedicated_account' and p_linked_account_id is null then
    raise exception 'a dedicated goal needs a linked account';
  end if;
  if p_funding_mode = 'virtual_reserve' and p_linked_account_id is not null then
    raise exception 'a virtual-reserve goal must not link an account';
  end if;

  if p_goal_id is null then
    insert into public.savings_goals (
      household_id, title, goal_type, currency, target_amount, target_date,
      priority, funding_mode, linked_account_id, status, include_in_safe_to_spend,
      emergency_months, note
    ) values (
      v_household, p_title, p_goal_type, p_currency, p_target_amount::numeric(20, 4),
      p_target_date, coalesce(p_priority, 'medium'), p_funding_mode, p_linked_account_id,
      coalesce(p_status, 'active'), p_include_in_safe_to_spend, p_emergency_months, p_note
    ) returning id into v_goal;
  else
    update public.savings_goals set
      title = p_title, goal_type = p_goal_type, currency = p_currency,
      target_amount = p_target_amount::numeric(20, 4), target_date = p_target_date,
      priority = coalesce(p_priority, 'medium'), funding_mode = p_funding_mode,
      linked_account_id = p_linked_account_id, status = coalesce(p_status, 'active'),
      include_in_safe_to_spend = p_include_in_safe_to_spend,
      emergency_months = p_emergency_months, note = p_note
    where id = p_goal_id
    returning id into v_goal;
  end if;

  -- A dedicated account is reserved for the goal → not spendable.
  if p_funding_mode = 'dedicated_account' and p_linked_account_id is not null then
    select * into v_acc from public.accounts where id = p_linked_account_id;
    if v_acc.is_liability is distinct from false then
      raise exception 'a liability account cannot back a goal';
    end if;
    update public.accounts set available_for_spending = false where id = p_linked_account_id;
  end if;

  return v_goal;
end;
$$;
revoke all on function public.save_savings_goal(
  uuid, text, text, text, text, text, text, date, uuid, boolean, int, text, text) from public;
revoke all on function public.save_savings_goal(
  uuid, text, text, text, text, text, text, date, uuid, boolean, int, text, text) from anon;
grant execute on function public.save_savings_goal(
  uuid, text, text, text, text, text, text, date, uuid, boolean, int, text, text) to authenticated;

-- ===========================================================================
-- 12. reserve_goal_funds — records a virtual reservation. Locks the account,
--   forbids over-reserving (reserve <= balance - already reserved), retry-safe
--   via client_request_id, concurrency-safe (double-click can't over-reserve).
-- ===========================================================================
create or replace function public.reserve_goal_funds(
  p_client_request_id uuid,
  p_goal_id uuid,
  p_account_id uuid,
  p_amount text,
  p_occurred_at date,
  p_note text default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_goal public.savings_goals;
  v_acc public.accounts;
  v_amount numeric(20, 4) := p_amount::numeric(20, 4);
  v_balance numeric(20, 4);
  v_reserved numeric(20, 4);
  v_existing uuid;
  v_event uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select id into v_existing from public.goal_reserve_events where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  -- Lock the account row: serializes concurrent reservations on it.
  select * into v_acc from public.accounts where id = p_account_id for update;
  if v_acc.id is null then
    raise exception 'account not found';
  end if;

  -- Re-check idempotency under the lock.
  select id into v_existing from public.goal_reserve_events where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_goal from public.savings_goals where id = p_goal_id;
  if v_goal.id is null then
    raise exception 'goal not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_acc.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_goal.household_id <> v_acc.household_id then
    raise exception 'goal and account are in different households';
  end if;
  if v_goal.funding_mode <> 'virtual_reserve' then
    raise exception 'only a virtual-reserve goal can reserve funds';
  end if;
  if v_acc.is_liability is distinct from false then
    raise exception 'funds can be reserved only from an asset account';
  end if;
  if v_acc.is_archived then
    raise exception 'the account is archived';
  end if;
  if v_acc.currency <> v_goal.currency then
    raise exception 'the account currency must match the goal currency';
  end if;
  if v_amount <= 0 then
    raise exception 'the amount must be positive';
  end if;

  select balance into v_balance from public.account_balances where account_id = p_account_id;
  v_balance := coalesce(v_balance, 0);
  select coalesce(sum(case event_type when 'reserve' then amount
    when 'release' then -amount else amount end), 0)
    into v_reserved
  from public.goal_reserve_events
  where account_id = p_account_id and is_archived = false;

  if v_amount > v_balance - v_reserved then
    raise exception 'the reservation exceeds the available balance on this account';
  end if;

  perform set_config('app.savings_ctx', 'on', true);
  insert into public.goal_reserve_events (
    household_id, goal_id, account_id, event_type, amount, currency, occurred_at,
    client_request_id, note
  ) values (
    v_acc.household_id, p_goal_id, p_account_id, 'reserve', v_amount, v_acc.currency,
    p_occurred_at, p_client_request_id, p_note
  ) returning id into v_event;

  return v_event;
exception when unique_violation then
  select id into v_existing from public.goal_reserve_events where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  raise;
end;
$$;
revoke all on function public.reserve_goal_funds(uuid, uuid, uuid, text, date, text) from public;
revoke all on function public.reserve_goal_funds(uuid, uuid, uuid, text, date, text) from anon;
grant execute on function public.reserve_goal_funds(uuid, uuid, uuid, text, date, text) to authenticated;

-- ===========================================================================
-- 13. release_goal_funds — releases part of a reservation. release <= currently
--   reserved for this goal on this account. Retry-safe and concurrency-safe.
-- ===========================================================================
create or replace function public.release_goal_funds(
  p_client_request_id uuid,
  p_goal_id uuid,
  p_account_id uuid,
  p_amount text,
  p_occurred_at date,
  p_note text default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_acc public.accounts;
  v_amount numeric(20, 4) := p_amount::numeric(20, 4);
  v_reserved numeric(20, 4);
  v_existing uuid;
  v_event uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select id into v_existing from public.goal_reserve_events where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_acc from public.accounts where id = p_account_id for update;
  if v_acc.id is null then
    raise exception 'account not found';
  end if;

  select id into v_existing from public.goal_reserve_events where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_acc.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_amount <= 0 then
    raise exception 'the amount must be positive';
  end if;

  select coalesce(sum(case event_type when 'reserve' then amount
    when 'release' then -amount else amount end), 0)
    into v_reserved
  from public.goal_reserve_events
  where goal_id = p_goal_id and account_id = p_account_id and is_archived = false;

  if v_amount > v_reserved then
    raise exception 'the release exceeds the reserved amount for this goal';
  end if;

  perform set_config('app.savings_ctx', 'on', true);
  insert into public.goal_reserve_events (
    household_id, goal_id, account_id, event_type, amount, currency, occurred_at,
    client_request_id, note
  ) values (
    v_acc.household_id, p_goal_id, p_account_id, 'release', v_amount, v_acc.currency,
    p_occurred_at, p_client_request_id, p_note
  ) returning id into v_event;

  return v_event;
exception when unique_violation then
  select id into v_existing from public.goal_reserve_events where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  raise;
end;
$$;
revoke all on function public.release_goal_funds(uuid, uuid, uuid, text, date, text) from public;
revoke all on function public.release_goal_funds(uuid, uuid, uuid, text, date, text) from anon;
grant execute on function public.release_goal_funds(uuid, uuid, uuid, text, date, text) to authenticated;

-- ===========================================================================
-- 14. archive_goal_reserve_event — reverses a reservation/release event. No
--   physical delete; idempotent.
-- ===========================================================================
create or replace function public.archive_goal_reserve_event(p_event_id uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_e public.goal_reserve_events;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select * into v_e from public.goal_reserve_events where id = p_event_id;
  if not found then
    raise exception 'event not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_e.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_e.is_archived then
    return;
  end if;
  perform set_config('app.savings_ctx', 'on', true);
  update public.goal_reserve_events set is_archived = true where id = p_event_id;
end;
$$;
revoke all on function public.archive_goal_reserve_event(uuid) from public;
revoke all on function public.archive_goal_reserve_event(uuid) from anon;
grant execute on function public.archive_goal_reserve_event(uuid) to authenticated;

-- ===========================================================================
-- 15. record_savings_interest — atomic real-interest engine. Creates the gross
--   income, the withholding-tax expense and the fee expense (each only when > 0)
--   on the savings account, links them via savings_interest_events. Retry-safe
--   (client_request_id). net = gross - withholding - fee (checked). Simple mode
--   passes withholding = fee = 0 (net = gross).
-- ===========================================================================
create or replace function public.record_savings_interest(
  p_client_request_id uuid,
  p_savings_account_id uuid,
  p_gross_amount text,
  p_withholding_amount text,
  p_fee_amount text,
  p_event_date date,
  p_note text default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_acc public.accounts;
  v_gross numeric(20, 4) := p_gross_amount::numeric(20, 4);
  v_wh numeric(20, 4) := coalesce(p_withholding_amount, '0')::numeric(20, 4);
  v_fee numeric(20, 4) := coalesce(p_fee_amount, '0')::numeric(20, 4);
  v_net numeric(20, 4);
  v_income_cat uuid;
  v_wh_cat uuid;
  v_fee_cat uuid;
  v_income_txn uuid;
  v_wh_txn uuid := null;
  v_fee_txn uuid := null;
  v_existing uuid;
  v_event uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select id into v_existing from public.savings_interest_events where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_acc from public.accounts where id = p_savings_account_id;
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
  if v_acc.is_liability is distinct from false then
    raise exception 'interest is credited only to an asset account';
  end if;
  if v_gross <= 0 then
    raise exception 'the gross interest must be positive';
  end if;
  if v_wh < 0 or v_fee < 0 then
    raise exception 'withholding and fee cannot be negative';
  end if;
  v_net := v_gross - v_wh - v_fee;
  if v_net < 0 then
    raise exception 'net interest cannot be negative (tax + fee exceed the gross)';
  end if;

  -- System categories (seeded/backfilled; created here only as a safety net).
  select id into v_income_cat from public.categories
    where household_id = v_acc.household_id and key = 'savings_interest';
  select id into v_wh_cat from public.categories
    where household_id = v_acc.household_id and key = 'withholding_tax';
  select id into v_fee_cat from public.categories
    where household_id = v_acc.household_id and key = 'bank_fees';
  if v_income_cat is null then
    insert into public.categories (household_id, key, kind, is_default)
    values (v_acc.household_id, 'savings_interest', 'income', true)
    on conflict (household_id, key) where key is not null do nothing;
    select id into v_income_cat from public.categories
      where household_id = v_acc.household_id and key = 'savings_interest';
  end if;
  if v_wh_cat is null then
    insert into public.categories (household_id, key, kind, is_default)
    values (v_acc.household_id, 'withholding_tax', 'expense', true)
    on conflict (household_id, key) where key is not null do nothing;
    select id into v_wh_cat from public.categories
      where household_id = v_acc.household_id and key = 'withholding_tax';
  end if;
  if v_fee_cat is null then
    insert into public.categories (household_id, key, kind, is_default)
    values (v_acc.household_id, 'bank_fees', 'expense', true)
    on conflict (household_id, key) where key is not null do nothing;
    select id into v_fee_cat from public.categories
      where household_id = v_acc.household_id and key = 'bank_fees';
  end if;

  -- A) Gross interest — income into the savings account.
  insert into public.transactions (
    household_id, type, status, source, account_id, category_id, currency,
    amount, occurred_at, description
  ) values (
    v_acc.household_id, 'income', 'cleared', 'manual', p_savings_account_id, v_income_cat,
    v_acc.currency, v_gross, p_event_date, p_note
  ) returning id into v_income_txn;

  -- B) Withholding tax — expense from the same account.
  if v_wh > 0 then
    insert into public.transactions (
      household_id, type, status, source, account_id, category_id, currency,
      amount, occurred_at, description
    ) values (
      v_acc.household_id, 'expense', 'cleared', 'manual', p_savings_account_id, v_wh_cat,
      v_acc.currency, v_wh, p_event_date, p_note
    ) returning id into v_wh_txn;
  end if;

  -- C) Bank fee — expense from the same account.
  if v_fee > 0 then
    insert into public.transactions (
      household_id, type, status, source, account_id, category_id, currency,
      amount, occurred_at, description
    ) values (
      v_acc.household_id, 'expense', 'cleared', 'manual', p_savings_account_id, v_fee_cat,
      v_acc.currency, v_fee, p_event_date, p_note
    ) returning id into v_fee_txn;
  end if;

  perform set_config('app.savings_ctx', 'on', true);
  insert into public.savings_interest_events (
    household_id, savings_account_id, event_date, currency, gross_amount,
    withholding_amount, fee_amount, net_amount, income_transaction_id,
    withholding_transaction_id, fee_transaction_id, client_request_id, note
  ) values (
    v_acc.household_id, p_savings_account_id, p_event_date, v_acc.currency, v_gross,
    v_wh, v_fee, v_net, v_income_txn, v_wh_txn, v_fee_txn, p_client_request_id, p_note
  ) returning id into v_event;

  return v_event;
exception when unique_violation then
  select id into v_existing from public.savings_interest_events where client_request_id = p_client_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  raise;
end;
$$;
revoke all on function public.record_savings_interest(uuid, uuid, text, text, text, date, text) from public;
revoke all on function public.record_savings_interest(uuid, uuid, text, text, text, date, text) from anon;
grant execute on function public.record_savings_interest(uuid, uuid, text, text, text, date, text) to authenticated;

-- ===========================================================================
-- 16. archive_savings_interest — reverses a recorded interest event atomically:
--   archives the component transactions and the event. No physical delete;
--   idempotent.
-- ===========================================================================
create or replace function public.archive_savings_interest(p_event_id uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_e public.savings_interest_events;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select * into v_e from public.savings_interest_events where id = p_event_id;
  if not found then
    raise exception 'event not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_e.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_e.is_archived then
    return;
  end if;

  perform set_config('app.savings_ctx', 'on', true);
  update public.transactions set is_archived = true
    where id in (v_e.income_transaction_id, v_e.withholding_transaction_id, v_e.fee_transaction_id)
      and id is not null;
  update public.savings_interest_events set is_archived = true where id = p_event_id;
end;
$$;
revoke all on function public.archive_savings_interest(uuid) from public;
revoke all on function public.archive_savings_interest(uuid) from anon;
grant execute on function public.archive_savings_interest(uuid) to authenticated;
