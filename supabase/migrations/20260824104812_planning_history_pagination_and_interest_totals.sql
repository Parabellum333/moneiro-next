-- Gate 21 / F-11-10: bound the four accumulating Planning histories and keep
-- all financial totals independent from the pages a browser has loaded.

create index debt_rate_periods_keyset_idx
  on public.debt_rate_periods (debt_detail_id, effective_from desc, id desc);
create index goal_reserve_events_keyset_idx
  on public.goal_reserve_events (goal_id, occurred_at desc, created_at desc, id desc);
create index savings_interest_events_keyset_idx
  on public.savings_interest_events (savings_account_id, event_date desc, created_at desc, id desc);
create index savings_rate_periods_keyset_idx
  on public.savings_rate_periods (savings_detail_id, effective_from desc, id desc);

create or replace function public.list_debt_rate_periods_page(
  p_household_id uuid,
  p_debt_detail_id uuid,
  p_limit integer default 20,
  p_cursor_effective_from date default null,
  p_cursor_id uuid default null
)
returns table (
  id uuid,
  debt_detail_id uuid,
  effective_from date,
  annual_rate text,
  source text,
  note text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if p_household_id is null or p_debt_detail_id is null then
    raise exception 'household and debt detail are required' using errcode = '22023';
  end if;
  if (p_cursor_effective_from is null) <> (p_cursor_id is null) then
    raise exception 'cursor must supply effective_from and id together, or none'
      using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.debt_details d
    where d.id = p_debt_detail_id and d.household_id = p_household_id
  ) then
    raise exception 'debt detail does not belong to this household' using errcode = '42501';
  end if;

  return query
  select r.id, r.debt_detail_id, r.effective_from,
         r.annual_rate::numeric(9, 6)::text, r.source, r.note
  from public.debt_rate_periods r
  where r.household_id = p_household_id
    and r.debt_detail_id = p_debt_detail_id
    and (p_cursor_id is null
      or (r.effective_from, r.id) < (p_cursor_effective_from, p_cursor_id))
  order by r.effective_from desc, r.id desc
  limit v_limit + 1;
end;
$$;

create or replace function public.list_goal_reserve_events_page(
  p_household_id uuid,
  p_goal_id uuid,
  p_limit integer default 20,
  p_cursor_occurred_at date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns table (
  id uuid,
  goal_id uuid,
  account_id uuid,
  event_type text,
  amount text,
  currency text,
  occurred_at date,
  note text,
  is_archived boolean,
  created_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_cursor_parts integer;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if p_household_id is null or p_goal_id is null then
    raise exception 'household and goal are required' using errcode = '22023';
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
  if not exists (
    select 1 from public.savings_goals g
    where g.id = p_goal_id and g.household_id = p_household_id
  ) then
    raise exception 'goal does not belong to this household' using errcode = '42501';
  end if;

  return query
  select e.id, e.goal_id, e.account_id, e.event_type,
         e.amount::numeric(20, 4)::text, e.currency, e.occurred_at,
         e.note, e.is_archived, e.created_at
  from public.goal_reserve_events e
  where e.household_id = p_household_id
    and e.goal_id = p_goal_id
    and not e.is_archived
    and (p_cursor_id is null
      or (e.occurred_at, e.created_at, e.id)
         < (p_cursor_occurred_at, p_cursor_created_at, p_cursor_id))
  order by e.occurred_at desc, e.created_at desc, e.id desc
  limit v_limit + 1;
end;
$$;

create or replace function public.list_savings_interest_events_page(
  p_household_id uuid,
  p_savings_account_id uuid,
  p_limit integer default 20,
  p_cursor_event_date date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns table (
  id uuid,
  savings_account_id uuid,
  event_date date,
  currency text,
  gross_amount text,
  withholding_amount text,
  fee_amount text,
  net_amount text,
  note text,
  is_archived boolean,
  created_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_cursor_parts integer;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if p_household_id is null or p_savings_account_id is null then
    raise exception 'household and savings account are required' using errcode = '22023';
  end if;
  v_cursor_parts :=
    (case when p_cursor_event_date is null then 0 else 1 end) +
    (case when p_cursor_created_at is null then 0 else 1 end) +
    (case when p_cursor_id is null then 0 else 1 end);
  if v_cursor_parts not in (0, 3) then
    raise exception 'cursor must supply event_date, created_at and id together, or none'
      using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.accounts a
    where a.id = p_savings_account_id
      and a.household_id = p_household_id
      and a.type = 'savings'
  ) then
    raise exception 'savings account does not belong to this household' using errcode = '42501';
  end if;

  return query
  select e.id, e.savings_account_id, e.event_date, e.currency,
         e.gross_amount::numeric(20, 4)::text,
         e.withholding_amount::numeric(20, 4)::text,
         e.fee_amount::numeric(20, 4)::text,
         e.net_amount::numeric(20, 4)::text,
         e.note, e.is_archived, e.created_at
  from public.savings_interest_events e
  where e.household_id = p_household_id
    and e.savings_account_id = p_savings_account_id
    and not e.is_archived
    and (p_cursor_id is null
      or (e.event_date, e.created_at, e.id)
         < (p_cursor_event_date, p_cursor_created_at, p_cursor_id))
  order by e.event_date desc, e.created_at desc, e.id desc
  limit v_limit + 1;
end;
$$;

create or replace function public.list_savings_rate_periods_page(
  p_household_id uuid,
  p_savings_detail_id uuid,
  p_limit integer default 20,
  p_cursor_effective_from date default null,
  p_cursor_id uuid default null
)
returns table (
  id uuid,
  savings_detail_id uuid,
  effective_from date,
  annual_rate text,
  source text,
  note text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if p_household_id is null or p_savings_detail_id is null then
    raise exception 'household and savings detail are required' using errcode = '22023';
  end if;
  if (p_cursor_effective_from is null) <> (p_cursor_id is null) then
    raise exception 'cursor must supply effective_from and id together, or none'
      using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.savings_details s
    where s.id = p_savings_detail_id and s.household_id = p_household_id
  ) then
    raise exception 'savings detail does not belong to this household' using errcode = '42501';
  end if;

  return query
  select r.id, r.savings_detail_id, r.effective_from,
         r.annual_rate::numeric(9, 6)::text, r.source, r.note
  from public.savings_rate_periods r
  where r.household_id = p_household_id
    and r.savings_detail_id = p_savings_detail_id
    and (p_cursor_id is null
      or (r.effective_from, r.id) < (p_cursor_effective_from, p_cursor_id))
  order by r.effective_from desc, r.id desc
  limit v_limit + 1;
end;
$$;

-- Whole-history interest totals, grouped by the account/currency that owns
-- them. Archived events remain excluded exactly as in the former client sum.
create or replace function public.summarize_savings_interest(
  p_household_id uuid
)
returns table (
  savings_account_id uuid,
  currency text,
  gross_amount text,
  withholding_amount text,
  fee_amount text,
  net_amount text,
  event_count integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if p_household_id is null then
    raise exception 'household is required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;

  return query
  select e.savings_account_id, e.currency,
         sum(e.gross_amount)::numeric(20, 4)::text,
         sum(e.withholding_amount)::numeric(20, 4)::text,
         sum(e.fee_amount)::numeric(20, 4)::text,
         sum(e.net_amount)::numeric(20, 4)::text,
         count(*)::integer
  from public.savings_interest_events e
  where e.household_id = p_household_id and not e.is_archived
  group by e.savings_account_id, e.currency
  order by e.savings_account_id, e.currency;
end;
$$;

-- Release choices need the whole signed reserve ledger, not the visible page.
create or replace function public.summarize_goal_account_reserves(
  p_household_id uuid
)
returns table (
  goal_id uuid,
  account_id uuid,
  currency text,
  reserved text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if p_household_id is null then
    raise exception 'household is required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;

  return query
  select e.goal_id, e.account_id, e.currency,
         sum(case e.event_type
           when 'reserve' then e.amount
           when 'release' then -e.amount
           else e.amount
         end)::numeric(20, 4)::text
  from public.goal_reserve_events e
  where e.household_id = p_household_id and not e.is_archived
  group by e.goal_id, e.account_id, e.currency
  order by e.goal_id, e.account_id, e.currency;
end;
$$;

revoke all on function public.list_debt_rate_periods_page(uuid, uuid, integer, date, uuid) from public, anon;
revoke all on function public.list_goal_reserve_events_page(uuid, uuid, integer, date, timestamptz, uuid) from public, anon;
revoke all on function public.list_savings_interest_events_page(uuid, uuid, integer, date, timestamptz, uuid) from public, anon;
revoke all on function public.list_savings_rate_periods_page(uuid, uuid, integer, date, uuid) from public, anon;
revoke all on function public.summarize_savings_interest(uuid) from public, anon;
revoke all on function public.summarize_goal_account_reserves(uuid) from public, anon;

grant execute on function public.list_debt_rate_periods_page(uuid, uuid, integer, date, uuid) to authenticated;
grant execute on function public.list_goal_reserve_events_page(uuid, uuid, integer, date, timestamptz, uuid) to authenticated;
grant execute on function public.list_savings_interest_events_page(uuid, uuid, integer, date, timestamptz, uuid) to authenticated;
grant execute on function public.list_savings_rate_periods_page(uuid, uuid, integer, date, uuid) to authenticated;
grant execute on function public.summarize_savings_interest(uuid) to authenticated;
grant execute on function public.summarize_goal_account_reserves(uuid) to authenticated;
