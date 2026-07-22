-- Moneiro finance hardening: structural tenant isolation, currency integrity,
-- rate separation, liability semantics, and split lockdown. New migration only
-- (does not modify applied migrations). No SECURITY DEFINER; functions are
-- SECURITY INVOKER with a fixed empty search_path.

-- ===========================================================================
-- 1. Household base currency (valid ISO 4217, nullable until known)
-- ===========================================================================
alter table public.households
  add column if not exists base_currency text;
alter table public.households
  add constraint households_base_currency_fmt
  check (base_currency is null or base_currency ~ '^[A-Z]{3}$');

-- ===========================================================================
-- 2. Composite unique targets for tenant + currency composite FKs
-- ===========================================================================
alter table public.accounts
  add constraint accounts_id_household_uk unique (id, household_id);
alter table public.accounts
  add constraint accounts_id_currency_uk unique (id, currency);
alter table public.categories
  add constraint categories_id_household_uk unique (id, household_id);

-- ===========================================================================
-- 3. Liability semantics
--   asset:      cash, checking, savings, investment, ewallet
--   liability:  card, loan
--   other:      user chooses (is_liability provided by the app)
-- A liability's balance is negative (money owed); net worth = sum of signed
-- balances, so a card expense lowers net worth and a card payment restores it.
-- ===========================================================================
alter table public.accounts
  add column if not exists is_liability boolean not null default false;

update public.accounts set is_liability = true where type in ('card', 'loan');
update public.accounts set is_liability = false
  where type in ('cash', 'checking', 'savings', 'investment', 'ewallet');

alter table public.accounts
  add constraint accounts_liability_by_type check (
    (type in ('cash', 'checking', 'savings', 'investment', 'ewallet')
      and is_liability = false)
    or (type in ('card', 'loan') and is_liability = true)
    or (type = 'other')
  );

-- Normalize is_liability by type for the fixed types (app need not compute it).
create or replace function public.set_account_liability()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.type in ('cash', 'checking', 'savings', 'investment', 'ewallet') then
    new.is_liability := false;
  elsif new.type in ('card', 'loan') then
    new.is_liability := true;
  end if; -- 'other' keeps the provided value
  return new;
end;
$$;
revoke all on function public.set_account_liability() from public;
revoke all on function public.set_account_liability() from anon;
revoke all on function public.set_account_liability() from authenticated;

create trigger accounts_set_liability
  before insert or update on public.accounts
  for each row execute function public.set_account_liability();

-- ===========================================================================
-- 4. Separate the two rate meanings
--   exchange_rate           : original currency -> household base currency
--   transfer_exchange_rate  : source account currency -> destination currency
-- ===========================================================================
alter table public.transactions
  add column if not exists transfer_exchange_rate numeric(20, 8);
alter table public.transactions
  add constraint transactions_transfer_rate_positive
  check (transfer_exchange_rate is null or transfer_exchange_rate > 0);

-- ===========================================================================
-- 5. Structural tenant + currency integrity via composite foreign keys.
--   account/category must belong to the transaction's household, and the
--   transaction currency must equal the account currency (same for the
--   transfer destination leg). Enforced by the database, not just RLS/UI.
-- ===========================================================================
alter table public.transactions
  add constraint transactions_account_same_household
  foreign key (account_id, household_id)
  references public.accounts (id, household_id);

alter table public.transactions
  add constraint transactions_to_account_same_household
  foreign key (to_account_id, household_id)
  references public.accounts (id, household_id);

alter table public.transactions
  add constraint transactions_category_same_household
  foreign key (category_id, household_id)
  references public.categories (id, household_id) on delete set null;

alter table public.transactions
  add constraint transactions_account_currency_match
  foreign key (account_id, currency)
  references public.accounts (id, currency);

alter table public.transactions
  add constraint transactions_to_account_currency_match
  foreign key (to_account_id, to_currency)
  references public.accounts (id, currency);

-- ===========================================================================
-- 6. Immutability of tenant identifiers and base currency (block UPDATE moves)
-- ===========================================================================
create or replace function public.forbid_household_change()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.household_id is distinct from old.household_id then
    raise exception 'household_id is immutable';
  end if;
  return new;
end;
$$;
revoke all on function public.forbid_household_change() from public;
revoke all on function public.forbid_household_change() from anon;
revoke all on function public.forbid_household_change() from authenticated;

create trigger accounts_forbid_household_change
  before update on public.accounts
  for each row execute function public.forbid_household_change();
create trigger categories_forbid_household_change
  before update on public.categories
  for each row execute function public.forbid_household_change();
create trigger transactions_forbid_household_change
  before update on public.transactions
  for each row execute function public.forbid_household_change();

-- Base currency may be initialized (null -> value) but not changed once
-- transactions exist, so historical base amounts stay coherent.
create or replace function public.guard_base_currency_change()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if old.base_currency is not null
     and new.base_currency is distinct from old.base_currency
     and exists (select 1 from public.transactions t where t.household_id = old.id)
  then
    raise exception 'base_currency cannot change once transactions exist';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_base_currency_change() from public;
revoke all on function public.guard_base_currency_change() from anon;
revoke all on function public.guard_base_currency_change() from authenticated;

create trigger households_guard_base_currency
  before update on public.households
  for each row execute function public.guard_base_currency_change();

-- ===========================================================================
-- 7. Replace the transfer-rate trigger with a single rate-setting trigger.
--   - transfer_exchange_rate = to_amount / amount (transfers only)
--   - exchange_rate/base_amount are the base-currency snapshot: 1:1 when the
--     original currency equals the household base, otherwise left empty
--     (no external / invented FX). base_currency records the snapshot base.
-- ===========================================================================
drop trigger if exists transactions_set_transfer_rate on public.transactions;

create or replace function public.set_transaction_rates()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_base text;
begin
  select h.base_currency into v_base
  from public.households h
  where h.id = new.household_id;

  new.base_currency := v_base;
  if v_base is not null and new.currency = v_base then
    new.exchange_rate := 1;
    new.base_amount := new.amount;
  else
    new.exchange_rate := null;
    new.base_amount := null;
  end if;

  if new.type = 'transfer'
     and new.amount is not null and new.to_amount is not null
     and new.amount <> 0 then
    new.transfer_exchange_rate := (new.to_amount / new.amount)::numeric(20, 8);
  else
    new.transfer_exchange_rate := null;
  end if;

  return new;
end;
$$;
revoke all on function public.set_transaction_rates() from public;
revoke all on function public.set_transaction_rates() from anon;
revoke all on function public.set_transaction_rates() from authenticated;

create trigger transactions_set_rates
  before insert or update on public.transactions
  for each row execute function public.set_transaction_rates();

-- ===========================================================================
-- 8. ensure_personal_setup: initialize households.base_currency from the
--   caller's completed profile (no invented fallback).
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
  v_base text;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select base_currency into v_base from public.profiles where id = v_uid;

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

    -- Initialize base currency if it was not set yet (never overwrite).
    update public.households
    set base_currency = v_base
    where id = v_household and base_currency is null and v_base is not null;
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
    ('fees', 'expense'), ('other_expense', 'expense')
  ) as d(key, kind)
  on conflict (household_id, key) where key is not null do nothing;

  return v_household;
end;
$$;
revoke all on function public.ensure_personal_setup() from public;
revoke all on function public.ensure_personal_setup() from anon;
grant execute on function public.ensure_personal_setup() to authenticated;

-- Backfill base currency for any pre-existing household (null -> profile value).
update public.households h
set base_currency = p.base_currency
from public.profiles p
where h.created_by = p.id and h.base_currency is null
  and p.base_currency is not null;

-- ===========================================================================
-- 9. Recreate account_balances to expose liability + net-worth flags.
--   Balance stays signed and in the account's own currency. Liabilities are
--   negative; net worth is the sum of signed balances of included accounts.
-- ===========================================================================
drop view if exists public.account_balances;
create view public.account_balances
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
  ), 0))::numeric(20, 4) as balance
from public.accounts a
left join public.transactions t
  on (t.account_id = a.id or t.to_account_id = a.id)
  and t.is_archived = false
group by a.id, a.household_id, a.currency, a.is_liability,
         a.include_in_net_worth, a.initial_balance;

revoke all on public.account_balances from anon;
revoke all on public.account_balances from authenticated;
grant select on public.account_balances to authenticated;

-- ===========================================================================
-- 10. Lock down transaction_splits until atomic, validated splits exist.
--   Keep SELECT (RLS), remove any INSERT/UPDATE path for authenticated so
--   invalid splits cannot be created directly.
--   Future invariant (documented in docs/finance-architecture.md): the sum of
--   a transaction's splits must equal the transaction amount, and every split
--   category must belong to the same household.
-- ===========================================================================
drop policy if exists transaction_splits_insert on public.transaction_splits;
drop policy if exists transaction_splits_update on public.transaction_splits;
revoke insert, update on public.transaction_splits from authenticated;

-- ===========================================================================
-- 11. Missing indexes flagged by the Advisor (unindexed foreign keys)
-- ===========================================================================
create index if not exists households_created_by_idx
  on public.households (created_by);
create index if not exists transactions_category_idx
  on public.transactions (category_id);
create index if not exists transaction_splits_category_idx
  on public.transaction_splits (category_id);
