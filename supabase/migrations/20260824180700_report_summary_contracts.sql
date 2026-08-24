-- Gate 27: bounded, auditable report summaries over the existing financial
-- source of truth. Every money value remains PostgreSQL numeric until it is
-- returned as text. Currencies are never converted or combined.

create index transactions_report_cash_flow_idx
  on public.transactions
    (household_id, occurred_at, currency, status, type)
  include (amount, account_id, category_id)
  where not is_archived and type in ('income', 'expense');

create index transactions_report_net_worth_idx
  on public.transactions (household_id, occurred_at)
  include (type, account_id, to_account_id, amount, to_amount)
  where not is_archived;

create or replace function public.get_report_cash_flow_daily(
  p_household_id uuid,
  p_date_from date,
  p_date_to date,
  p_account_ids uuid[] default null,
  p_category_ids uuid[] default null,
  p_currencies text[] default null
)
returns table (
  report_date date,
  currency text,
  status text,
  income_amount text,
  expense_amount text,
  transaction_count bigint
)
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_household_id is null then
    raise exception using errcode = '22023', message = 'household id is required';
  end if;
  if p_date_from is null or p_date_to is null or p_date_from > p_date_to then
    raise exception using errcode = '22023', message = 'report date range is invalid';
  end if;
  if p_date_to - p_date_from > 365 then
    raise exception using errcode = '22023', message = 'report date range cannot exceed 366 days';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_currencies, array[]::text[])) code
    where code is null or code !~ '^[A-Z]{3}$'
  ) then
    raise exception using errcode = '22023', message = 'report currency filter is invalid';
  end if;

  return query
  select
    t.occurred_at as report_date,
    t.currency,
    t.status,
    coalesce(sum(t.amount) filter (where t.type = 'income'), 0)::text,
    coalesce(sum(t.amount) filter (where t.type = 'expense'), 0)::text,
    count(*)::bigint
  from public.transactions t
  where t.household_id = p_household_id
    and not t.is_archived
    and t.type in ('income', 'expense')
    and t.occurred_at between p_date_from and p_date_to
    and (p_account_ids is null or t.account_id = any (p_account_ids))
    and (p_category_ids is null or t.category_id = any (p_category_ids))
    and (p_currencies is null or t.currency = any (p_currencies))
  group by t.occurred_at, t.currency, t.status
  order by t.occurred_at, t.currency, t.status;
end;
$$;

create or replace function public.get_report_spending_by_category(
  p_household_id uuid,
  p_date_from date,
  p_date_to date,
  p_account_ids uuid[] default null,
  p_category_ids uuid[] default null,
  p_currencies text[] default null
)
returns table (
  category_id uuid,
  category_key text,
  category_name text,
  currency text,
  status text,
  expense_amount text,
  transaction_count bigint,
  first_occurred_at date,
  last_occurred_at date
)
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_household_id is null then
    raise exception using errcode = '22023', message = 'household id is required';
  end if;
  if p_date_from is null or p_date_to is null or p_date_from > p_date_to then
    raise exception using errcode = '22023', message = 'report date range is invalid';
  end if;
  if p_date_to - p_date_from > 365 then
    raise exception using errcode = '22023', message = 'report date range cannot exceed 366 days';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_currencies, array[]::text[])) code
    where code is null or code !~ '^[A-Z]{3}$'
  ) then
    raise exception using errcode = '22023', message = 'report currency filter is invalid';
  end if;

  return query
  select
    t.category_id,
    c.key,
    c.name,
    t.currency,
    t.status,
    sum(t.amount)::text,
    count(*)::bigint,
    min(t.occurred_at),
    max(t.occurred_at)
  from public.transactions t
  left join public.categories c on c.id = t.category_id
  where t.household_id = p_household_id
    and not t.is_archived
    and t.type = 'expense'
    and t.occurred_at between p_date_from and p_date_to
    and (p_account_ids is null or t.account_id = any (p_account_ids))
    and (p_category_ids is null or t.category_id = any (p_category_ids))
    and (p_currencies is null or t.currency = any (p_currencies))
  group by t.category_id, c.key, c.name, t.currency, t.status
  order by t.currency, t.status, sum(t.amount) desc, t.category_id nulls last;
end;
$$;

create or replace function public.get_report_net_worth_daily(
  p_household_id uuid,
  p_date_from date,
  p_date_to date,
  p_account_ids uuid[] default null,
  p_currencies text[] default null
)
returns table (
  report_date date,
  currency text,
  net_worth text,
  account_count bigint,
  effect_count bigint
)
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_household_id is null then
    raise exception using errcode = '22023', message = 'household id is required';
  end if;
  if p_date_from is null or p_date_to is null or p_date_from > p_date_to then
    raise exception using errcode = '22023', message = 'report date range is invalid';
  end if;
  if p_date_to - p_date_from > 365 then
    raise exception using errcode = '22023', message = 'report date range cannot exceed 366 days';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_currencies, array[]::text[])) code
    where code is null or code !~ '^[A-Z]{3}$'
  ) then
    raise exception using errcode = '22023', message = 'report currency filter is invalid';
  end if;

  return query
  with eligible_accounts as materialized (
    select a.id, a.currency, a.initial_balance
    from public.accounts a
    where a.household_id = p_household_id
      and not a.is_archived
      and a.include_in_net_worth
      and (p_account_ids is null or a.id = any (p_account_ids))
      and (p_currencies is null or a.currency = any (p_currencies))
  ), effects as materialized (
    select
      t.occurred_at as effect_date,
      a.currency,
      case t.type
        when 'income' then t.amount
        when 'expense' then -t.amount
        when 'adjustment' then t.amount
        when 'transfer' then -t.amount
      end as amount
    from public.transactions t
    join eligible_accounts a on a.id = t.account_id
    where t.household_id = p_household_id
      and not t.is_archived
      and t.occurred_at <= p_date_to

    union all

    select t.occurred_at, a.currency, t.to_amount
    from public.transactions t
    join eligible_accounts a on a.id = t.to_account_id
    where t.household_id = p_household_id
      and not t.is_archived
      and t.type = 'transfer'
      and t.occurred_at <= p_date_to
  ), currency_opening as (
    select
      a.currency,
      sum(a.initial_balance) + coalesce((
        select sum(e.amount) from effects e
        where e.currency = a.currency and e.effect_date < p_date_from
      ), 0) as opening_amount,
      count(*)::bigint as account_count,
      coalesce((
        select count(*) from effects e
        where e.currency = a.currency and e.effect_date < p_date_from
      ), 0)::bigint as opening_effect_count
    from eligible_accounts a
    group by a.currency
  ), daily_effects as (
    select e.effect_date, e.currency, sum(e.amount) as amount,
      count(*)::bigint as effect_count
    from effects e
    where e.effect_date >= p_date_from
    group by e.effect_date, e.currency
  ), report_grid as (
    select d::date as report_date, o.currency, o.opening_amount,
      o.account_count, o.opening_effect_count,
      coalesce(e.amount, 0) as daily_amount,
      coalesce(e.effect_count, 0)::bigint as daily_effect_count
    from generate_series(p_date_from, p_date_to, interval '1 day') d
    cross join currency_opening o
    left join daily_effects e on e.effect_date = d::date and e.currency = o.currency
  )
  select
    g.report_date,
    g.currency,
    (g.opening_amount + sum(g.daily_amount) over (
      partition by g.currency order by g.report_date
      rows between unbounded preceding and current row
    ))::text as net_worth,
    g.account_count,
    (g.opening_effect_count + sum(g.daily_effect_count) over (
      partition by g.currency order by g.report_date
      rows between unbounded preceding and current row
    ))::bigint as effect_count
  from report_grid g
  order by g.report_date, g.currency;
end;
$$;

revoke all on function public.get_report_cash_flow_daily(uuid, date, date, uuid[], uuid[], text[])
  from public, anon;
revoke all on function public.get_report_spending_by_category(uuid, date, date, uuid[], uuid[], text[])
  from public, anon;
revoke all on function public.get_report_net_worth_daily(uuid, date, date, uuid[], text[])
  from public, anon;

grant execute on function public.get_report_cash_flow_daily(uuid, date, date, uuid[], uuid[], text[])
  to authenticated;
grant execute on function public.get_report_spending_by_category(uuid, date, date, uuid[], uuid[], text[])
  to authenticated;
grant execute on function public.get_report_net_worth_daily(uuid, date, date, uuid[], text[])
  to authenticated;
