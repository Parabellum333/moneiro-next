-- Moneiro planning foundation: recurring rules & occurrences, monthly budgets,
-- and debt details. New migration only. All money is numeric; balances/spending
-- are derived, never duplicated. RLS on every exposed table (TO authenticated,
-- membership/ownership; viewers read-only), no anon, no DELETE, no cross-house
-- references. Functions are SECURITY INVOKER, search_path='', not public/anon.
-- Financial dates are stored as `date` (local calendar days, no time zone).

-- ===========================================================================
-- 0. Composite-unique targets for the new composite foreign keys
-- ===========================================================================
alter table public.households
  add constraint households_id_base_currency_uk unique (id, base_currency);
alter table public.transactions
  add constraint transactions_id_household_uk unique (id, household_id);

-- ===========================================================================
-- 1. Recurring rules & occurrences
-- ===========================================================================
create table public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in ('expense', 'income', 'transfer')),
  account_id uuid not null references public.accounts (id) on delete restrict,
  category_id uuid references public.categories (id) on delete set null,
  amount numeric(20, 4) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  to_account_id uuid references public.accounts (id) on delete restrict,
  to_amount numeric(20, 4),
  to_currency text,
  merchant text check (merchant is null or char_length(merchant) <= 120),
  description text check (description is null or char_length(description) <= 500),
  frequency text not null check (
    frequency in ('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly')
  ),
  start_date date not null,
  end_date date,
  next_due_date date not null,
  status text not null default 'active'
    check (status in ('active', 'suspended', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recurring_rules_end_after_start
    check (end_date is null or end_date >= start_date),
  constraint recurring_rules_transfer_shape check (
    (kind = 'transfer'
      and to_account_id is not null and to_amount is not null and to_amount > 0
      and to_currency is not null and to_account_id <> account_id
      and category_id is null)
    or
    (kind <> 'transfer'
      and to_account_id is null and to_amount is null and to_currency is null)
  ),
  constraint recurring_rules_id_household_uk unique (id, household_id),
  -- Same-household + currency integrity (mirrors transactions).
  constraint recurring_rules_account_same_household
    foreign key (account_id, household_id)
    references public.accounts (id, household_id),
  constraint recurring_rules_to_account_same_household
    foreign key (to_account_id, household_id)
    references public.accounts (id, household_id),
  constraint recurring_rules_category_same_household
    foreign key (category_id, household_id)
    references public.categories (id, household_id) on delete set null,
  constraint recurring_rules_account_currency_match
    foreign key (account_id, currency)
    references public.accounts (id, currency),
  constraint recurring_rules_to_account_currency_match
    foreign key (to_account_id, to_currency)
    references public.accounts (id, currency)
);

create table public.recurring_occurrences (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  rule_id uuid not null references public.recurring_rules (id) on delete cascade,
  due_date date not null,
  status text not null default 'planned'
    check (status in ('planned', 'paid', 'skipped', 'overdue')),
  transaction_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recurring_occurrences_rule_due_uk unique (rule_id, due_date),
  constraint recurring_occurrences_rule_same_household
    foreign key (rule_id, household_id)
    references public.recurring_rules (id, household_id) on delete cascade,
  constraint recurring_occurrences_txn_same_household
    foreign key (transaction_id, household_id)
    references public.transactions (id, household_id) on delete set null,
  -- A paid occurrence must link a transaction; others must not.
  constraint recurring_occurrences_paid_shape check (
    (status = 'paid' and transaction_id is not null)
    or (status <> 'paid' and transaction_id is null)
  )
);

-- ===========================================================================
-- 2. Budgets (monthly, in the household base currency)
-- ===========================================================================
create table public.budget_periods (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  month date not null,
  currency text not null,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint budget_periods_month_first_day
    check (date_trunc('month', month)::date = month),
  constraint budget_periods_id_household_uk unique (id, household_id),
  -- Budget currency must equal the household base currency.
  constraint budget_periods_currency_is_base
    foreign key (household_id, currency)
    references public.households (id, base_currency)
);

-- Exactly one active budget per household and month.
create unique index budget_periods_active_uk
  on public.budget_periods (household_id, month) where status = 'active';

create table public.budget_allocations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  period_id uuid not null references public.budget_periods (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete restrict,
  amount numeric(20, 4) not null default 0 check (amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint budget_allocations_period_category_uk unique (period_id, category_id),
  constraint budget_allocations_period_same_household
    foreign key (period_id, household_id)
    references public.budget_periods (id, household_id) on delete cascade,
  constraint budget_allocations_category_same_household
    foreign key (category_id, household_id)
    references public.categories (id, household_id)
);

-- ===========================================================================
-- 3. Debt details (1:1 with an existing liability account)
-- ===========================================================================
create table public.debt_details (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  creditor text check (creditor is null or char_length(creditor) <= 120),
  initial_principal numeric(20, 4) check (initial_principal is null or initial_principal >= 0),
  apr numeric(9, 6) not null default 0 check (apr >= 0),
  min_payment numeric(20, 4) check (min_payment is null or min_payment >= 0),
  due_day int check (due_day is null or due_day between 1 and 31),
  statement_day int check (statement_day is null or statement_day between 1 and 31),
  start_date date,
  strategy text check (strategy is null or strategy in ('minimum', 'snowball', 'avalanche')),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint debt_details_account_uk unique (account_id),
  constraint debt_details_account_same_household
    foreign key (account_id, household_id)
    references public.accounts (id, household_id)
);

-- The linked account must be a liability (currency is the account's — not stored).
create or replace function public.check_debt_account()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare v_is_liability boolean;
begin
  select is_liability into v_is_liability
  from public.accounts where id = new.account_id;
  if v_is_liability is distinct from true then
    raise exception 'debt_details.account_id must reference a liability account';
  end if;
  return new;
end;
$$;
revoke all on function public.check_debt_account() from public;
revoke all on function public.check_debt_account() from anon;
revoke all on function public.check_debt_account() from authenticated;
create trigger debt_details_check_account
  before insert or update on public.debt_details
  for each row execute function public.check_debt_account();

-- ===========================================================================
-- 4. updated_at + household_id immutability triggers (reuse existing functions)
-- ===========================================================================
create trigger recurring_rules_set_updated_at before update on public.recurring_rules
  for each row execute function public.set_updated_at();
create trigger recurring_occurrences_set_updated_at before update on public.recurring_occurrences
  for each row execute function public.set_updated_at();
create trigger budget_periods_set_updated_at before update on public.budget_periods
  for each row execute function public.set_updated_at();
create trigger budget_allocations_set_updated_at before update on public.budget_allocations
  for each row execute function public.set_updated_at();
create trigger debt_details_set_updated_at before update on public.debt_details
  for each row execute function public.set_updated_at();

create trigger recurring_rules_forbid_household_change before update on public.recurring_rules
  for each row execute function public.forbid_household_change();
create trigger recurring_occurrences_forbid_household_change before update on public.recurring_occurrences
  for each row execute function public.forbid_household_change();
create trigger budget_periods_forbid_household_change before update on public.budget_periods
  for each row execute function public.forbid_household_change();
create trigger budget_allocations_forbid_household_change before update on public.budget_allocations
  for each row execute function public.forbid_household_change();
create trigger debt_details_forbid_household_change before update on public.debt_details
  for each row execute function public.forbid_household_change();

-- ===========================================================================
-- 5. Indexes (household, due_date, month, status, account, and every FK)
-- ===========================================================================
create index recurring_rules_household_idx on public.recurring_rules (household_id);
create index recurring_rules_household_status_idx on public.recurring_rules (household_id, status);
create index recurring_rules_next_due_idx on public.recurring_rules (household_id, next_due_date);
create index recurring_rules_account_household_idx on public.recurring_rules (account_id, household_id);
create index recurring_rules_account_currency_idx on public.recurring_rules (account_id, currency);
create index recurring_rules_to_account_household_idx on public.recurring_rules (to_account_id, household_id);
create index recurring_rules_to_account_currency_idx on public.recurring_rules (to_account_id, to_currency);
create index recurring_rules_category_household_idx on public.recurring_rules (category_id, household_id);

create index recurring_occurrences_rule_idx on public.recurring_occurrences (rule_id);
create index recurring_occurrences_household_due_idx on public.recurring_occurrences (household_id, due_date);
create index recurring_occurrences_household_status_idx on public.recurring_occurrences (household_id, status);
create index recurring_occurrences_rule_household_idx on public.recurring_occurrences (rule_id, household_id);
create index recurring_occurrences_txn_household_idx on public.recurring_occurrences (transaction_id, household_id);

create index budget_periods_household_month_idx on public.budget_periods (household_id, month);
create index budget_periods_household_currency_idx on public.budget_periods (household_id, currency);

create index budget_allocations_household_idx on public.budget_allocations (household_id);
create index budget_allocations_period_household_idx on public.budget_allocations (period_id, household_id);
create index budget_allocations_category_household_idx on public.budget_allocations (category_id, household_id);

create index debt_details_household_idx on public.debt_details (household_id);
create index debt_details_account_household_idx on public.debt_details (account_id, household_id);

-- ===========================================================================
-- 6. Data API grants — anon none; authenticated select/insert/update (no DELETE)
-- ===========================================================================
revoke all on table public.recurring_rules from anon, authenticated;
revoke all on table public.recurring_occurrences from anon, authenticated;
revoke all on table public.budget_periods from anon, authenticated;
revoke all on table public.budget_allocations from anon, authenticated;
revoke all on table public.debt_details from anon, authenticated;

grant select, insert, update on table public.recurring_rules to authenticated;
grant select, insert, update on table public.recurring_occurrences to authenticated;
grant select, insert, update on table public.budget_periods to authenticated;
grant select, insert, update on table public.budget_allocations to authenticated;
grant select, insert, update on table public.debt_details to authenticated;

-- ===========================================================================
-- 7. RLS — member reads; owner/admin/member write; viewer read-only
-- ===========================================================================
alter table public.recurring_rules enable row level security;
alter table public.recurring_occurrences enable row level security;
alter table public.budget_periods enable row level security;
alter table public.budget_allocations enable row level security;
alter table public.debt_details enable row level security;

-- recurring_rules
create policy recurring_rules_select on public.recurring_rules for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = recurring_rules.household_id and m.user_id = (select auth.uid())));
create policy recurring_rules_insert on public.recurring_rules for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = recurring_rules.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy recurring_rules_update on public.recurring_rules for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = recurring_rules.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = recurring_rules.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- recurring_occurrences
create policy recurring_occurrences_select on public.recurring_occurrences for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = recurring_occurrences.household_id and m.user_id = (select auth.uid())));
create policy recurring_occurrences_insert on public.recurring_occurrences for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = recurring_occurrences.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy recurring_occurrences_update on public.recurring_occurrences for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = recurring_occurrences.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = recurring_occurrences.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- budget_periods
create policy budget_periods_select on public.budget_periods for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = budget_periods.household_id and m.user_id = (select auth.uid())));
create policy budget_periods_insert on public.budget_periods for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = budget_periods.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy budget_periods_update on public.budget_periods for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = budget_periods.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = budget_periods.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- budget_allocations
create policy budget_allocations_select on public.budget_allocations for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = budget_allocations.household_id and m.user_id = (select auth.uid())));
create policy budget_allocations_insert on public.budget_allocations for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = budget_allocations.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy budget_allocations_update on public.budget_allocations for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = budget_allocations.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = budget_allocations.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- debt_details
create policy debt_details_select on public.debt_details for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = debt_details.household_id and m.user_id = (select auth.uid())));
create policy debt_details_insert on public.debt_details for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = debt_details.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));
create policy debt_details_update on public.debt_details for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = debt_details.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = debt_details.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

-- ===========================================================================
-- 8. Budget progress view (security_invoker; RLS of base tables applies).
--   Spending is derived from real, non-archived EXPENSE transactions in the
--   base currency. Transfers/income are not budget spending. Transactions
--   without a valid base conversion (base_amount is null) are NOT summed; they
--   are reported separately as `unconverted_count`. Pending is kept separate
--   from cleared. Money is emitted as text (exact decimal strings).
-- ===========================================================================
create view public.budget_progress with (security_invoker = on) as
select
  a.id as allocation_id,
  a.household_id,
  a.period_id,
  bp.month,
  bp.currency,
  a.category_id,
  a.amount::text as planned,
  coalesce((
    select sum(t.base_amount) from public.transactions t
    where t.household_id = a.household_id and t.category_id = a.category_id
      and t.type = 'expense' and t.is_archived = false and t.status = 'cleared'
      and t.base_amount is not null
      and t.occurred_at >= bp.month
      and t.occurred_at < (bp.month + interval '1 month')::date
  ), 0)::numeric(20, 4)::text as spent_cleared,
  coalesce((
    select sum(t.base_amount) from public.transactions t
    where t.household_id = a.household_id and t.category_id = a.category_id
      and t.type = 'expense' and t.is_archived = false and t.status = 'pending'
      and t.base_amount is not null
      and t.occurred_at >= bp.month
      and t.occurred_at < (bp.month + interval '1 month')::date
  ), 0)::numeric(20, 4)::text as spent_pending,
  (a.amount - coalesce((
    select sum(t.base_amount) from public.transactions t
    where t.household_id = a.household_id and t.category_id = a.category_id
      and t.type = 'expense' and t.is_archived = false and t.status = 'cleared'
      and t.base_amount is not null
      and t.occurred_at >= bp.month
      and t.occurred_at < (bp.month + interval '1 month')::date
  ), 0))::numeric(20, 4)::text as remaining,
  (
    select count(*) from public.transactions t
    where t.household_id = a.household_id and t.category_id = a.category_id
      and t.type = 'expense' and t.is_archived = false
      and t.base_amount is null
      and t.occurred_at >= bp.month
      and t.occurred_at < (bp.month + interval '1 month')::date
  )::int as unconverted_count
from public.budget_allocations a
join public.budget_periods bp on bp.id = a.period_id;

revoke all on public.budget_progress from anon;
revoke all on public.budget_progress from authenticated;
grant select on public.budget_progress to authenticated;

-- ===========================================================================
-- 9. Occurrence generation (idempotent). Month/quarter/year steps use
--   PostgreSQL month-interval arithmetic, which deterministically clamps a
--   start day beyond a month's length to that month's last day (e.g. Jan 31 ->
--   Feb 28/29). SECURITY INVOKER: all inserts pass the caller's RLS.
-- ===========================================================================
create or replace function public.generate_occurrences(p_rule uuid, p_until date)
  returns integer
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_rule public.recurring_rules;
  v_i int := 0;
  v_date date;
  v_generated int := 0;
  v_rows int;
begin
  select * into v_rule from public.recurring_rules where id = p_rule;
  if not found then
    raise exception 'recurring rule not found';
  end if;
  if v_rule.status <> 'active' then
    return 0;
  end if;

  loop
    exit when v_i > 2000;
    v_date := case v_rule.frequency
      when 'weekly' then v_rule.start_date + (v_i * 7)
      when 'biweekly' then v_rule.start_date + (v_i * 14)
      when 'monthly' then (v_rule.start_date + (v_i || ' months')::interval)::date
      when 'quarterly' then (v_rule.start_date + ((v_i * 3) || ' months')::interval)::date
      when 'yearly' then (v_rule.start_date + (v_i || ' years')::interval)::date
    end;
    exit when v_date > p_until;
    if v_rule.end_date is null or v_date <= v_rule.end_date then
      insert into public.recurring_occurrences (household_id, rule_id, due_date, status)
      values (v_rule.household_id, p_rule, v_date, 'planned')
      on conflict (rule_id, due_date) do nothing;
      get diagnostics v_rows = row_count;
      v_generated := v_generated + v_rows;
    end if;
    v_i := v_i + 1;
  end loop;

  update public.recurring_rules
  set next_due_date = coalesce(
    (select min(due_date) from public.recurring_occurrences
     where rule_id = p_rule and status = 'planned'),
    v_rule.next_due_date)
  where id = p_rule;

  return v_generated;
end;
$$;
revoke all on function public.generate_occurrences(uuid, date) from public;
revoke all on function public.generate_occurrences(uuid, date) from anon;
grant execute on function public.generate_occurrences(uuid, date) to authenticated;

-- ===========================================================================
-- 10. Mark an occurrence paid — atomically creates and links a real
--   transaction from the rule. Never called automatically: the app invokes it
--   only on explicit user confirmation. Re-marking a paid occurrence raises,
--   so no duplicate transaction is ever created.
-- ===========================================================================
create or replace function public.mark_occurrence_paid(p_occurrence uuid, p_paid_date date default null)
  returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_occ public.recurring_occurrences;
  v_rule public.recurring_rules;
  v_txn uuid;
  v_date date;
begin
  select * into v_occ from public.recurring_occurrences where id = p_occurrence;
  if not found then
    raise exception 'occurrence not found';
  end if;
  if v_occ.status = 'paid' then
    raise exception 'occurrence already paid';
  end if;

  select * into v_rule from public.recurring_rules where id = v_occ.rule_id;
  v_date := coalesce(p_paid_date, v_occ.due_date);

  insert into public.transactions (
    household_id, type, status, source, account_id, category_id, amount, currency,
    to_account_id, to_amount, to_currency, merchant, description, occurred_at
  ) values (
    v_rule.household_id, v_rule.kind, 'cleared', 'manual', v_rule.account_id,
    v_rule.category_id, v_rule.amount, v_rule.currency, v_rule.to_account_id,
    v_rule.to_amount, v_rule.to_currency, v_rule.merchant, v_rule.description, v_date
  ) returning id into v_txn;

  update public.recurring_occurrences
  set status = 'paid', transaction_id = v_txn
  where id = p_occurrence;

  return v_txn;
end;
$$;
revoke all on function public.mark_occurrence_paid(uuid, date) from public;
revoke all on function public.mark_occurrence_paid(uuid, date) from anon;
grant execute on function public.mark_occurrence_paid(uuid, date) to authenticated;

-- Mark an occurrence skipped (no transaction created).
create or replace function public.mark_occurrence_skipped(p_occurrence uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare v_status text;
begin
  select status into v_status from public.recurring_occurrences where id = p_occurrence;
  if not found then
    raise exception 'occurrence not found';
  end if;
  if v_status = 'paid' then
    raise exception 'a paid occurrence cannot be skipped';
  end if;
  update public.recurring_occurrences set status = 'skipped' where id = p_occurrence;
end;
$$;
revoke all on function public.mark_occurrence_skipped(uuid) from public;
revoke all on function public.mark_occurrence_skipped(uuid) from anon;
grant execute on function public.mark_occurrence_skipped(uuid) to authenticated;
