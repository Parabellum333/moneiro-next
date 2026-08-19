-- ===========================================================================
-- Premium 1.0 Gate 9b-e-d-b — Emergency Fund financial correctness.
--
-- Two findings, both audited in Gate 9b-e-d-a and both addressed here.
--
-- F-9b-e-1: the monthly essential figure was averaged from `useTransactions()`
-- — the household-wide list capped at 100 rows. Demonstrated numerically: with
-- 300 essential expenses in the window the panel understated the average by
-- 66.7%, and with 100 newer NON-essential rows ahead of them it reported
-- "insufficient history" while 20 essential expenses existed. The fix is to
-- aggregate in the database, where no cap applies.
--
-- F-9b-e-3: the panel summed `base_amount` (household base currency) and
-- labelled every figure with `savings_goals.currency`, which is tied to the
-- linked ACCOUNT's currency and never to `households.base_currency`. A RON
-- figure could be shown as EUR, and `deficit = target - current` subtracted a
-- goal-currency balance from a base-currency target. The trigger below stops
-- new incompatible goals; the UI handles the legacy ones without rewriting a
-- single row.
--
-- Nothing here computes the product's formula. This returns RAW TOTALS; the
-- monthly average and the recommendation stay in TypeScript, in one place.
-- `safeToSpend`, the debt formulas, reconciliation, matching and FX are
-- untouched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- One household's essential spending over a closed date window.
--
-- `security invoker`: RLS on `public.transactions` and `public.categories`
-- stays in force and is the real isolation boundary. The membership check
-- below turns "RLS silently returned nothing" into an explicit refusal.
--
-- The window is CLOSED on both ends. That is what excludes future-dated
-- transactions when the caller passes the profile's own day as `p_until` —
-- the previous client-side filter had no upper bound at all, so a transaction
-- dated next month was averaged into this month's essentials.
--
-- Only `base_amount` is read, so nothing is converted here and nothing can be
-- summed across currencies: a row whose base amount is unknown is COUNTED,
-- never coerced to zero.
-- ---------------------------------------------------------------------------
create or replace function public.summarize_essential_spend(
  p_household_id uuid,
  p_since date,
  p_until date
)
returns table (
  base_currency text,
  -- Money leaves this function as TEXT, exactly as `budget_period_progress`
  -- already does for its own aggregated totals. `numeric` would be serialised
  -- as a JSON number and rounded through an IEEE double before any TypeScript
  -- ran; the app's rule is exact decimal strings end to end, so the exact
  -- decimal string is what crosses the boundary.
  cleared_total text,
  pending_total text,
  cleared_count integer,
  pending_count integer,
  unconverted_count integer,
  window_since date,
  window_until date
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_base_currency text;
begin
  if v_uid is null then
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null or p_since is null or p_until is null then
    raise exception 'household and both window bounds are required'
      using errcode = '22023';
  end if;

  if p_since > p_until then
    raise exception 'the window starts after it ends'
      using errcode = '22023';
  end if;

  -- A bound, so a caller cannot ask the database to scan a decade. 400 days
  -- comfortably covers the three-month window plus any future widening.
  if (p_until - p_since) > 400 then
    raise exception 'the window may not exceed 400 days'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household'
      using errcode = '42501';
  end if;

  -- The currency every figure below is denominated in. Read from the
  -- household, never from a goal or an account — that mismatch is F-9b-e-3.
  select h.base_currency into v_base_currency
  from public.households h
  where h.id = p_household_id;

  return query
  select
    v_base_currency,
    coalesce(sum(t.base_amount) filter (
      where t.status = 'cleared' and t.base_amount is not null
    ), 0)::numeric(20, 4)::text,
    coalesce(sum(t.base_amount) filter (
      where t.status = 'pending' and t.base_amount is not null
    ), 0)::numeric(20, 4)::text,
    count(*) filter (where t.status = 'cleared' and t.base_amount is not null)::integer,
    count(*) filter (where t.status = 'pending' and t.base_amount is not null)::integer,
    -- Unknown base amount: reported so the UI can disclose an incomplete
    -- picture, never folded into a total as if it were zero.
    count(*) filter (where t.base_amount is null)::integer,
    p_since,
    p_until
  from public.transactions t
  join public.categories c
    on c.id = t.category_id
   and c.household_id = t.household_id
  where t.household_id = p_household_id
    and t.is_archived = false
    and t.type = 'expense'
    and t.occurred_at >= p_since
    and t.occurred_at <= p_until
    and c.is_essential = true
    and c.is_archived = false;
end;
$$;

revoke execute on function public.summarize_essential_spend(uuid, date, date) from public;
revoke execute on function public.summarize_essential_spend(uuid, date, date) from anon;
grant execute on function public.summarize_essential_spend(uuid, date, date) to authenticated;

comment on function public.summarize_essential_spend(uuid, date, date) is
  'Gate 9b-e-d-b — essential expense totals for one household over a closed '
  'date window, in households.base_currency. Returns RAW TOTALS only: the '
  'monthly average and the emergency-fund recommendation stay in TypeScript. '
  'Cleared and pending are separate; rows without base_amount are counted, '
  'never summed. security invoker: RLS remains the isolation boundary.';

-- ---------------------------------------------------------------------------
-- An emergency-fund goal must be denominated in the household's base currency.
--
-- A CHECK constraint cannot express this (it spans two tables) and a NOT VALID
-- foreign key would still invalidate legacy rows the moment they were touched.
-- A trigger on INSERT and on UPDATE OF the three columns that can create the
-- mismatch refuses only a NEW incompatible state: an existing legacy goal
-- stays readable, editable in every other respect, and is never rewritten,
-- converted or deleted.
--
-- `security invoker` (the default for a trigger function here) with a pinned
-- search_path — it needs no elevated rights, because it only reads the
-- household row the caller is already writing against.
-- ---------------------------------------------------------------------------
create or replace function public.check_emergency_fund_currency()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_base_currency text;
begin
  if new.goal_type is distinct from 'emergency_fund' then
    return new;
  end if;

  select h.base_currency into v_base_currency
  from public.households h
  where h.id = new.household_id;

  if v_base_currency is null then
    raise exception 'the household has no base currency'
      using errcode = '23514';
  end if;

  -- Only a NEW mismatch is refused. On UPDATE, a row that was already
  -- mismatched and stays exactly as mismatched is left alone, so legacy data
  -- remains editable rather than becoming permanently unsaveable.
  if new.currency is distinct from v_base_currency then
    if tg_op = 'UPDATE'
       and old.goal_type = 'emergency_fund'
       and old.currency = new.currency
       and old.household_id = new.household_id then
      return new;
    end if;
    raise exception
      'an emergency fund goal must use the household base currency (%), not %',
      v_base_currency, new.currency
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists savings_goals_emergency_currency on public.savings_goals;
create trigger savings_goals_emergency_currency
  before insert or update of household_id, goal_type, currency
  on public.savings_goals
  for each row
  execute function public.check_emergency_fund_currency();

comment on function public.check_emergency_fund_currency() is
  'Gate 9b-e-d-b — refuses a NEW emergency-fund goal whose currency is not the '
  'household base currency (finding F-9b-e-3). Deliberately backward '
  'compatible: an already-mismatched legacy goal is never rewritten and stays '
  'editable, so long as the mismatch itself is not made worse.';
