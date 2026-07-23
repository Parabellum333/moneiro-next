-- Require a household base currency and tie it to a complete profile.
-- New migration only (applied migrations are unchanged). No SECURITY DEFINER;
-- functions stay SECURITY INVOKER with a fixed empty search_path.
-- Precondition verified before writing this migration: zero households have a
-- NULL base_currency (no currency is invented here).

-- 1. households.base_currency becomes NOT NULL (ISO 4217 check already exists).
alter table public.households
  alter column base_currency set not null;

-- 2. A profile that has completed onboarding must have every required regional
--    field set. Incomplete profiles (onboarding_completed = false) are allowed.
alter table public.profiles
  add constraint profiles_onboarding_complete_fields check (
    onboarding_completed = false
    or (
      country_code is not null
      and fiscal_residence_country_code is not null
      and locale is not null
      and base_currency is not null
      and timezone is not null
    )
  );

-- 3. ensure_personal_setup refuses to create a household unless the caller's
--    profile is complete (base currency present). No invented fallback.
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
    ('fees', 'expense'), ('other_expense', 'expense')
  ) as d(key, kind)
  on conflict (household_id, key) where key is not null do nothing;

  return v_household;
end;
$$;
revoke all on function public.ensure_personal_setup() from public;
revoke all on function public.ensure_personal_setup() from anon;
grant execute on function public.ensure_personal_setup() to authenticated;

-- 4. Base currency may never change once transactions exist — including the
--    NULL -> value case (defensive; the column is now NOT NULL anyway).
create or replace function public.guard_base_currency_change()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.base_currency is distinct from old.base_currency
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

-- 5. A transaction is refused if the household has no base currency. The base
--    snapshot is 1:1 only when the currency equals the base; for any other
--    currency exchange_rate/base_amount stay NULL (no invented FX).
--    Future: an FX service will supply validated rates through a controlled
--    path (a dedicated, audited rate source), never client-provided values.
create or replace function public.set_transaction_rates()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_base text;
begin
  select h.base_currency into v_base
  from public.households h
  where h.id = new.household_id;

  if v_base is null then
    raise exception 'household base currency is required before recording transactions';
  end if;

  new.base_currency := v_base;
  if new.currency = v_base then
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
