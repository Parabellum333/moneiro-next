-- ===========================================================================
-- Premium 1.0 Gate 10-b — per-debt keyset pagination for payment history.
--
-- Finding F-10-1. `listDebtPayments` read EVERY debt payment the household had
-- ever made, household-wide, with no limit:
--
--   .from('debt_payments').select(...).eq('household_id', id)
--   .order('payment_date', { ascending: false })       -- no .limit()
--
-- Both the Debts tab and the debt contract page called it, then filtered by
-- account in the browser. Payments accumulate monthly per debt, for the life of
-- the debt, so this grows without bound: measured on a ten-year, two-debt
-- household (5 000 payments) it materialised and sorted all 5 000 rows and
-- shipped every one of them to the client to render a handful.
--
-- This is the same class as F-9b-1, which Gate 9b-a fixed everywhere else and
-- never reached debts. Owner decision 7 of 2026-08-18 says unbounded queries
-- are repaired BEFORE any UI overhaul, which is why this migration is Phase A
-- of Gate 10 rather than a footnote to it.
--
-- The ordering was also not total. `payment_date` is a DATE, and the payment
-- RPCs happily record several payments against one debt on one day — three of
-- them share a date in the fixtures below, and real households do the same when
-- they split a payment or pay a card twice in a week. `created_at` narrows it
-- and `id` closes it.
--
-- Finding F-10-2. One consumer does NOT merely render the rows.
-- `DebtContractPage` sums the whole history in the browser:
--
--   const live = accountPayments.filter((p) => !p.is_archived)
--   principal: sumAmounts(live.map((p) => p.principal_source_amount)), …
--   count:     live.filter((p) => p.fulfills_scheduled_payment).length
--
-- and that count is then passed to `contractualSchedule(debt, account, periods,
-- paid.count)` as `paidInstallments`, which decides how much of the
-- amortization schedule is marked already paid. Those are financial figures,
-- not decoration. Pagination alone would turn them into the sum of the first
-- twenty payments presented as the sum of all of them — a wrong number shown
-- with total confidence, which is worse than the unbounded read it replaced.
--
-- So `summarize_debt_payments` below computes them in the database, over the
-- complete history, independently of what any page loaded. Payoff strategy,
-- amortization terms and the progress bar are untouched: those derive from the
-- ACCOUNT BALANCE, the APR and the contract, never from the payment list.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The index, measured rather than assumed.
--
-- `(debt_account_id, payment_date desc, created_at desc, id desc)` is exactly
-- the ORDER BY, so the planner walks it and stops at `limit + 1`.
--
-- Measured on 55 000 payments, 50 000 of them on a single debt:
--
--   without it   the planner used `debt_payments_debt_account_idx` and
--                top-N sorted the debt's ENTIRE history on every page
--   with it      first page  0.651 ms, Index Scan, no sort
--                deep page   0.376 ms, with the row-value cursor pushed into
--                            the Index Cond
--
-- 3 664 kB at that scale. Deliberately NOT partial on `is_archived`, even
-- though the list filters on it: `is_archived` flips both ways — reversing a
-- payment sets it, Gate 11's restore will clear it — and a partial index has to
-- add and remove rows on every one of those. A reversed payment is also a rare
-- event, so the filter costs a cheap recheck on a handful of rows and buys back
-- an index that does not churn.
--
-- `debt_payments_date_idx (debt_account_id, payment_date)` is a usable PREFIX
-- of this one but stops before both tiebreakers, so it cannot order the page.
-- It is deliberately NOT dropped: it serves other queries, and deciding it is
-- redundant needs its own evidence rather than an assumption here.
-- ---------------------------------------------------------------------------
create index if not exists debt_payments_keyset_idx
  on public.debt_payments (
    debt_account_id,
    payment_date desc,
    created_at desc,
    id desc
  );

comment on index public.debt_payments_keyset_idx is
  'Gate 10-b — the ORDER BY of list_debt_payments_page, so one page is an '
  'index walk instead of a sort of the whole debt history.';

-- ---------------------------------------------------------------------------
-- One keyset page of ONE debt's payment history, newest first.
--
-- Scoped to a single debt account on purpose. The old read was household-wide
-- and narrowed in the browser, which is what made it unbounded: a household
-- with five debts paid for a decade downloaded all five histories to show one.
--
-- The caller asks for `p_limit + 1`. The extra row is a SENTINEL proving more
-- history exists; the client drops it. That is why there is no count: an exact
-- total would be a second scan of the same set for a number that is stale the
-- moment a concurrent payment lands, and the UI never states one.
--
-- `security invoker`: RLS on `public.debt_payments` stays the isolation
-- boundary. The membership and ownership checks below are defence in depth and
-- a clearer error than an empty page.
--
-- Money crosses as `numeric(20,4)::text`. PostgREST serialises a `numeric` as
-- an unquoted JSON number, which `JSON.parse` turns into an IEEE-754 double —
-- finding F-9b-e-h-1, fixed for three other RPCs in Gate 9b-e-i and not
-- repeated here. Each column is cast at ITS OWN declared scale: the amounts are
-- `numeric(20,4)`, but `transfer_exchange_rate` is `numeric(20,8)`. Casting the
-- rate to four decimals would round 0.20500000 to 0.2050 and lose the rest.
-- ---------------------------------------------------------------------------
create or replace function public.list_debt_payments_page(
  p_household_id uuid,
  p_debt_account_id uuid,
  p_limit integer default 20,
  p_cursor_payment_date date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns table (
  id uuid,
  debt_account_id uuid,
  source_account_id uuid,
  payment_kind text,
  payment_date date,
  source_currency text,
  total_source_amount text,
  principal_source_amount text,
  interest_source_amount text,
  fee_source_amount text,
  debt_currency text,
  principal_debt_amount text,
  transfer_exchange_rate text,
  fulfills_scheduled_payment boolean,
  notes text,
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
  v_limit integer;
  v_cursor_parts integer;
begin
  if v_uid is null then
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null or p_debt_account_id is null then
    raise exception 'household and debt account are required'
      using errcode = '22023';
  end if;

  -- A cursor is a POSITION, and a position needs all three coordinates. A
  -- partial cursor would silently degrade the keyset to a weaker comparison
  -- and start skipping rows at a tie, so it is refused outright.
  v_cursor_parts :=
    (case when p_cursor_payment_date is null then 0 else 1 end) +
    (case when p_cursor_created_at is null then 0 else 1 end) +
    (case when p_cursor_id is null then 0 else 1 end);

  if v_cursor_parts not in (0, 3) then
    raise exception 'cursor must supply payment_date, created_at and id together, or none'
      using errcode = '22023';
  end if;

  -- The cap is enforced HERE, not only in the client: a caller asking for
  -- 100000 rows gets 100. `least`/`greatest` normalise rather than refuse, so
  -- a harmless out-of-range value does not become an error page.
  v_limit := least(greatest(coalesce(p_limit, 20), 1), 100);

  -- Membership. RLS would already return zero rows for a household the caller
  -- is not in; this turns that silence into an explicit refusal.
  if not exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household'
      using errcode = '42501';
  end if;

  -- A valid household id must not be pairable with someone else's debt
  -- account. Without this a member of household A could probe for the
  -- existence of B's debts by watching which ids return nothing.
  if not exists (
    select 1
    from public.accounts a
    where a.id = p_debt_account_id
      and a.household_id = p_household_id
  ) then
    raise exception 'account does not belong to this household'
      using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.debt_account_id,
    p.source_account_id,
    p.payment_kind,
    p.payment_date,
    p.source_currency,
    p.total_source_amount::numeric(20, 4)::text,
    p.principal_source_amount::numeric(20, 4)::text,
    p.interest_source_amount::numeric(20, 4)::text,
    p.fee_source_amount::numeric(20, 4)::text,
    p.debt_currency,
    p.principal_debt_amount::numeric(20, 4)::text,
    -- A rate, not an amount: its own column type, its own scale.
    p.transfer_exchange_rate::numeric(20, 8)::text,
    p.fulfills_scheduled_payment,
    p.notes,
    p.is_archived,
    p.created_at
  from public.debt_payments p
  where p.household_id = p_household_id
    and p.debt_account_id = p_debt_account_id
    -- Reversed payments are excluded, which is what the history has always
    -- shown: `DebtPaymentHistory` filtered `!p.is_archived` in the browser.
    -- The filter moves HERE so a page of twenty is twenty payments a person
    -- can see — filtering after the limit would return pages that render
    -- three rows and a "Load more" button, which is not a page size at all.
    -- `summarize_debt_payments` still reports `archived_count`, so the
    -- interface can say that reversals happened without this list implying
    -- they are still owed. Surfacing or restoring them is Gate 11's work.
    and not p.is_archived
    and (
      p_cursor_id is null
      or (p.payment_date, p.created_at, p.id)
         < (p_cursor_payment_date, p_cursor_created_at, p_cursor_id)
    )
  order by p.payment_date desc, p.created_at desc, p.id desc
  limit v_limit + 1;
end;
$$;

revoke all on function public.list_debt_payments_page(
  uuid, uuid, integer, date, timestamptz, uuid
) from public, anon;

grant execute on function public.list_debt_payments_page(
  uuid, uuid, integer, date, timestamptz, uuid
) to authenticated;

comment on function public.list_debt_payments_page(
  uuid, uuid, integer, date, timestamptz, uuid
) is
  'Gate 10-b — one keyset page of ONE debt account''s payment history, newest '
  'first, ordered by (payment_date, created_at, id) desc. Returns limit + 1 '
  'rows so the caller detects truncation from a sentinel instead of a count. '
  'Money crosses as numeric(20,4)::text and the transfer rate as '
  'numeric(20,8)::text — each at its own declared scale — so PostgREST cannot '
  'serialise them as JSON numbers. '
  'Reversed (archived) payments are excluded, in the database rather than '
  'after the limit, so a page of twenty is twenty visible payments. '
  'security invoker: RLS remains the isolation boundary.';

-- ---------------------------------------------------------------------------
-- What has actually been paid on ONE debt, over its WHOLE history.
--
-- This exists so the figures on the contract page stop depending on how many
-- rows the list happened to load. It is the aggregate half of the same repair:
-- the page above is bounded, and everything derived from more than a page comes
-- from here instead.
--
-- Archived payments are excluded from every total, exactly as they are from the
-- list. A reversed payment has had its transactions archived and the debt
-- balance restored, so counting it would claim money that is owed again has
-- been paid. `archived_count` is still reported, because "three of your
-- payments were reversed" is worth saying — it is simply not a total.
--
-- `source_currency_count` exists because the sums CANNOT always be stated as
-- one figure. A RON loan can be paid from a EUR account, and then
-- `total_source_amount` is euros while the account is lei. Summing those into a
-- single number and labelling it with the debt's currency is simply wrong. The
-- database will not guess: it reports how many distinct source currencies the
-- history uses and names the currency only when there is exactly one, leaving
-- the interface to say "mixed currencies" rather than invent a total. The debt
-- side has no such ambiguity — `principal_debt_amount` is always in the debt's
-- own currency — so `principal_paid_debt` is always a single honest figure.
-- ---------------------------------------------------------------------------
create or replace function public.summarize_debt_payments(
  p_household_id uuid,
  p_debt_account_id uuid
)
returns table (
  principal_paid text,
  interest_paid text,
  fee_paid text,
  total_paid text,
  source_currency text,
  source_currency_count integer,
  principal_paid_debt text,
  debt_currency text,
  scheduled_fulfilled_count integer,
  payment_count integer,
  archived_count integer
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
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null or p_debt_account_id is null then
    raise exception 'household and debt account are required'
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

  if not exists (
    select 1
    from public.accounts a
    where a.id = p_debt_account_id
      and a.household_id = p_household_id
  ) then
    raise exception 'account does not belong to this household'
      using errcode = '42501';
  end if;

  return query
  select
    coalesce(sum(p.principal_source_amount) filter (where not p.is_archived), 0)
      ::numeric(20, 4)::text,
    coalesce(sum(p.interest_source_amount) filter (where not p.is_archived), 0)
      ::numeric(20, 4)::text,
    coalesce(sum(p.fee_source_amount) filter (where not p.is_archived), 0)
      ::numeric(20, 4)::text,
    coalesce(sum(p.total_source_amount) filter (where not p.is_archived), 0)
      ::numeric(20, 4)::text,
    -- Named only when unambiguous; null the moment two currencies are mixed.
    case
      when count(distinct p.source_currency) filter (where not p.is_archived) = 1
      then min(p.source_currency) filter (where not p.is_archived)
    end,
    count(distinct p.source_currency) filter (where not p.is_archived)::integer,
    coalesce(sum(p.principal_debt_amount) filter (where not p.is_archived), 0)
      ::numeric(20, 4)::text,
    min(p.debt_currency),
    count(*) filter (where not p.is_archived and p.fulfills_scheduled_payment)::integer,
    count(*) filter (where not p.is_archived)::integer,
    count(*) filter (where p.is_archived)::integer
  from public.debt_payments p
  where p.household_id = p_household_id
    and p.debt_account_id = p_debt_account_id;
end;
$$;

revoke all on function public.summarize_debt_payments(uuid, uuid) from public, anon;
grant execute on function public.summarize_debt_payments(uuid, uuid) to authenticated;

comment on function public.summarize_debt_payments(uuid, uuid) is
  'Gate 10-b — what has actually been paid on ONE debt, over its whole '
  'history, so the contract page never derives a figure from a loaded page. '
  'Reversed (archived) payments are excluded from every total, exactly as '
  'they are from the list, but archived_count still reports them. '
  'Money crosses as numeric(20,4)::text. '
  'source_currency is named only when the history uses exactly one; '
  'source_currency_count lets the caller refuse to state a mixed-currency '
  'total instead of inventing one.';
