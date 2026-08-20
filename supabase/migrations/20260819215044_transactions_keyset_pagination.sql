-- ===========================================================================
-- Premium 1.0 Gate 9b-e-e-b — Money → Transactions, keyset pagination.
--
-- The general transactions list was a single `.limit(100)` page, filtered
-- CLIENT-SIDE by seven filters. That was honest only because the UI disclosed
-- the scope it had searched. The moment a "Load more" exists, the disclosure
-- stops being true: a filter that matches nothing on page 1 would report "0
-- results" while the matches sit on page 3.
--
-- Gate 9b-e-e-a established the contract this implements:
--
--   * the current ordering is NOT total. `record_debt_payment` and
--     `reserve_goal_funds` each insert 2-3 rows sharing `occurred_at` (one
--     payment date) AND `created_at` (`now()` is transaction-start time, one
--     transaction). `(occurred_at, created_at)` is therefore provably
--     non-unique in real data, and any paging built on it can duplicate or
--     skip rows at a page boundary. The primary key closes the order.
--
--   * the six STRUCTURAL filters move into the database. Text search stays
--     client-side over the loaded pages for now, with the scope stated in the
--     UI — normalising it server-side needs an extension, a column and an
--     index, which is its own gate.
--
-- Three functions, one index. No offset, no range, no count.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The keyset index for the unfiltered household list.
--
-- `(household_id, occurred_at desc, created_at desc, id desc)` is exactly the
-- ORDER BY, so the planner can walk it and stop at `limit + 1` instead of
-- sorting the household's whole history on every page. Partial on
-- `is_archived = false` because the general list never shows an archived row
-- and the predicate is constant for this query.
--
-- `(household_id, occurred_at desc)` already exists and is a usable PREFIX of
-- this one, but it stops before both tiebreakers, so the planner still has to
-- sort within each day. It is deliberately NOT dropped here: it serves other
-- queries, and deciding it is redundant needs EXPLAIN against real data in its
-- own audit rather than an assumption in this migration.
-- ---------------------------------------------------------------------------
create index if not exists transactions_household_keyset_idx
  on public.transactions (
    household_id,
    occurred_at desc,
    created_at desc,
    id desc
  )
  where is_archived = false;

-- ---------------------------------------------------------------------------
-- One keyset page of the household's transactions, newest first.
--
-- Ordering is TOTAL: `occurred_at` (a date, so many rows share one),
-- `created_at` (one RPC writing three rows shares it exactly), then `id`.
-- The comparison is a row-value comparison in that same precedence, which is
-- what makes "everything strictly after this position" a single, indexable
-- predicate rather than three chained OR groups.
--
-- The caller asks for `p_limit + 1`. The extra row is a SENTINEL proving more
-- history exists; the client drops it. That is why this function does no
-- `count` — a count would be a second full scan of the filtered set for a
-- number that is stale the moment a concurrent write lands.
--
-- ONE ROW PER TRANSACTION. Unlike the account ledger, this list must never
-- emit a transfer twice, so there is no `union all` over the two legs: the
-- account and currency filters test both legs inside a single WHERE.
--
-- `security invoker`: RLS on `public.transactions` stays in force and is the
-- real isolation boundary. A forged cursor cannot cross households — the
-- policy already restricts every row to the caller's memberships. The
-- membership check below is defence in depth and a clearer error than an
-- empty page.
-- ---------------------------------------------------------------------------
create or replace function public.list_transactions_page(
  p_household_id uuid,
  p_limit integer default 100,
  p_cursor_occurred_at date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null,
  p_account_id uuid default null,
  p_category_id uuid default null,
  p_without_category boolean default false,
  p_type text default null,
  p_currency text default null,
  p_date_from date default null,
  p_date_to date default null
)
returns table (
  id uuid,
  type text,
  status text,
  source text,
  account_id uuid,
  category_id uuid,
  amount numeric,
  currency text,
  to_account_id uuid,
  to_amount numeric,
  to_currency text,
  merchant text,
  description text,
  occurred_at date,
  created_at timestamptz,
  base_amount numeric,
  is_archived boolean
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
  v_without_category boolean := coalesce(p_without_category, false);
begin
  if v_uid is null then
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null then
    raise exception 'household is required'
      using errcode = '22023';
  end if;

  -- A cursor is a POSITION, and a position needs all three coordinates. A
  -- partial cursor would silently degrade the keyset to a weaker comparison
  -- and start skipping rows at a tie, so it is refused outright.
  v_cursor_parts :=
    (case when p_cursor_occurred_at is null then 0 else 1 end) +
    (case when p_cursor_created_at is null then 0 else 1 end) +
    (case when p_cursor_id is null then 0 else 1 end);

  if v_cursor_parts not in (0, 3) then
    raise exception 'cursor must supply occurred_at, created_at and id together, or none'
      using errcode = '22023';
  end if;

  -- "This exact category" and "no category at all" are different questions.
  -- Asking both at once has no answer, so it is a caller error rather than a
  -- silently empty page.
  if v_without_category and p_category_id is not null then
    raise exception 'category and without-category cannot both be requested'
      using errcode = '22023';
  end if;

  -- An inverted range would silently return nothing, which reads exactly like
  -- "this household has no transactions". Refuse instead.
  if p_date_from is not null and p_date_to is not null and p_date_from > p_date_to then
    raise exception 'the date range starts after it ends'
      using errcode = '22023';
  end if;

  -- The cap is enforced HERE, not only in the client: a caller asking for
  -- 100000 rows gets 100. `least`/`greatest` normalise rather than refuse, so
  -- a harmless out-of-range value does not become an error page.
  v_limit := least(greatest(coalesce(p_limit, 100), 1), 100);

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

  -- A valid household id must not be pairable with someone else's account or
  -- category id. Without these two checks a member of household A could probe
  -- for the existence of B's rows by watching which filters return nothing.
  if p_account_id is not null and not exists (
    select 1
    from public.accounts a
    where a.id = p_account_id
      and a.household_id = p_household_id
  ) then
    raise exception 'account does not belong to this household'
      using errcode = '42501';
  end if;

  if p_category_id is not null and not exists (
    select 1
    from public.categories c
    where c.id = p_category_id
      and c.household_id = p_household_id
  ) then
    raise exception 'category does not belong to this household'
      using errcode = '42501';
  end if;

  return query
  select
    t.id, t.type, t.status, t.source, t.account_id, t.category_id,
    t.amount, t.currency, t.to_account_id, t.to_amount, t.to_currency,
    t.merchant, t.description, t.occurred_at, t.created_at,
    t.base_amount, t.is_archived
  from public.transactions t
  where t.household_id = p_household_id
    -- Archived rows are never in the general list. Pending AND cleared both
    -- are: this is a ledger of record, not a settled-only view.
    and t.is_archived = false
    and (
      p_cursor_id is null
      or (t.occurred_at, t.created_at, t.id)
         < (p_cursor_occurred_at, p_cursor_created_at, p_cursor_id)
    )
    -- A transfer belongs to BOTH of its accounts, so filtering by either must
    -- find it — and find it exactly once, which is why this is a predicate
    -- rather than a union over the legs.
    and (
      p_account_id is null
      or t.account_id = p_account_id
      or t.to_account_id = p_account_id
    )
    and (p_category_id is null or t.category_id = p_category_id)
    and (not v_without_category or t.category_id is null)
    and (p_type is null or t.type = p_type)
    -- Same reasoning as the account leg: a cross-currency transfer really does
    -- involve both currencies. Nothing is converted to make them comparable.
    and (
      p_currency is null
      or t.currency = p_currency
      or t.to_currency = p_currency
    )
    -- Inclusive on both ends, compared as stored. No upper bound is imposed
    -- beyond the caller's: a future-dated transaction is a real entry in a
    -- ledger of record and must be visible.
    and (p_date_from is null or t.occurred_at >= p_date_from)
    and (p_date_to is null or t.occurred_at <= p_date_to)
  order by t.occurred_at desc, t.created_at desc, t.id desc
  limit v_limit + 1;
end;
$$;

revoke all on function public.list_transactions_page(
  uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date
) from public, anon;

grant execute on function public.list_transactions_page(
  uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date
) to authenticated;

comment on function public.list_transactions_page(
  uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date
) is
  'Gate 9b-e-e-b — one keyset page of a household''s transactions, newest '
  'first, ordered by (occurred_at, created_at, id) desc. Returns limit + 1 '
  'rows so the caller detects truncation from a sentinel instead of a count. '
  'The six structural filters are applied here, in the database, so an empty '
  'result really means empty. A transfer appears exactly once. security '
  'invoker: RLS remains the isolation boundary.';

-- ---------------------------------------------------------------------------
-- Every currency the household has ever used, for the currency filter.
--
-- The filter's options used to be derived from the fetched page
-- (`currenciesIn(transactions)`), so a currency used only in older rows was
-- not offerable at all — the user could not filter for something that
-- existed. Deriving them from the loaded PAGES would have exactly the same
-- defect, one page later.
--
-- Both legs, distinct, no conversion, no count. A currency is a label here,
-- never an amount.
-- ---------------------------------------------------------------------------
create or replace function public.list_transaction_currencies(
  p_household_id uuid
)
returns table (currency text)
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

  if p_household_id is null then
    raise exception 'household is required'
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

  return query
  select code.currency
  from (
    select t.currency
    from public.transactions t
    where t.household_id = p_household_id
      and t.is_archived = false
    union
    select t.to_currency
    from public.transactions t
    where t.household_id = p_household_id
      and t.is_archived = false
      and t.to_currency is not null
  ) as code(currency)
  order by code.currency asc;
end;
$$;

revoke all on function public.list_transaction_currencies(uuid) from public, anon;
grant execute on function public.list_transaction_currencies(uuid) to authenticated;

comment on function public.list_transaction_currencies(uuid) is
  'Gate 9b-e-e-b — the distinct currencies a household''s non-archived '
  'transactions use, across BOTH transfer legs, sorted. The authoritative '
  'source for the currency filter''s options, so a currency present only in '
  'unloaded history is still offerable. No conversion, no count.';

-- ---------------------------------------------------------------------------
-- Transactions by id, for the reconciliation enrichment join (F-9b-e-e-2).
--
-- `buildCandidates` enriched account-scoped statement effects (bounded at
-- 1000) from the household-wide list capped at 100. Any transaction outside
-- the newest hundred arrived with `description: null, merchant: null`, so the
-- matching engine's text overlap scored 0 — losing up to 0.1 of the score AND
-- the `text_similar` reason it displays — and `txLabel` degraded to a raw
-- id fragment. Nothing disclosed it.
--
-- The fix is to fetch exactly the ids the candidates already reference. It is
-- an RPC rather than `.in(...)` because 1500 uuids is roughly 55 kB of URL,
-- well past what proxies reliably accept; POST carries the array as a body.
--
-- The cap is derived from the real bounds this feeds — RECON_LIMITS.effects
-- (1000) plus RECON_LIMITS.matches (500) — not a number chosen to look round.
-- ---------------------------------------------------------------------------
create or replace function public.get_transactions_by_ids(
  p_household_id uuid,
  p_transaction_ids uuid[]
)
returns table (
  id uuid,
  type text,
  status text,
  source text,
  account_id uuid,
  category_id uuid,
  amount numeric,
  currency text,
  to_account_id uuid,
  to_amount numeric,
  to_currency text,
  merchant text,
  description text,
  occurred_at date,
  created_at timestamptz,
  base_amount numeric,
  is_archived boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ids uuid[];
begin
  if v_uid is null then
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null or p_transaction_ids is null then
    raise exception 'household and transaction ids are required'
      using errcode = '22023';
  end if;

  -- Deduplicated and null-stripped before the cap is measured, so a caller
  -- repeating one id a thousand times is not refused for it.
  select coalesce(array_agg(distinct x), '{}'::uuid[])
    into v_ids
  from unnest(p_transaction_ids) as x
  where x is not null;

  -- RECON_LIMITS.effects (1000) + RECON_LIMITS.matches (500).
  if array_length(v_ids, 1) > 1500 then
    raise exception 'at most 1500 transaction ids may be requested at once'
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

  return query
  select
    t.id, t.type, t.status, t.source, t.account_id, t.category_id,
    t.amount, t.currency, t.to_account_id, t.to_amount, t.to_currency,
    t.merchant, t.description, t.occurred_at, t.created_at,
    t.base_amount, t.is_archived
  from public.transactions t
  where t.household_id = p_household_id
    -- Parity with the list this replaces: it excluded archived rows, so a
    -- candidate's enrichment must not start appearing for archived ones.
    and t.is_archived = false
    and t.id = any (v_ids);
end;
$$;

revoke all on function public.get_transactions_by_ids(uuid, uuid[]) from public, anon;
grant execute on function public.get_transactions_by_ids(uuid, uuid[]) to authenticated;

comment on function public.get_transactions_by_ids(uuid, uuid[]) is
  'Gate 9b-e-e-b — transactions by id, household-scoped and non-archived, for '
  'the reconciliation enrichment join (finding F-9b-e-e-2). Ids are '
  'deduplicated and capped at 1500 (RECON_LIMITS.effects + matches). Returns '
  'only ids that were asked for and only rows of this household. Changes no '
  'score, no reason and no candidate eligibility — it only supplies the '
  'merchant and description the join was silently missing.';
