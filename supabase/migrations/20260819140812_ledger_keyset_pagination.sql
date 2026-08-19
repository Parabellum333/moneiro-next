-- ===========================================================================
-- Premium 1.0 Gate 9b-e-b — keyset pagination for the per-account ledger.
--
-- Gate 9b-d shipped the ledger capped at 100 rows with no way to reach older
-- history. The audit (Gate 9b-e-a) established why this needs an RPC rather
-- than a PostgREST query, and the owner approved that route:
--
--   * The page predicate is `(account_id = X OR to_account_id = X) AND
--     <keyset>`. Through PostgREST that is two separate `or=` parameters,
--     which depends on repeated-parameter AND semantics the repository cannot
--     prove without an executable database.
--   * More importantly, `a OR b` over two columns is resolved by a BitmapOr,
--     and a bitmap scan produces NO ordered output — the planner must sort the
--     whole matching set on every page, which is exactly the cost keyset
--     pagination exists to avoid. The efficient shape is two index-ordered
--     branches merged after the fact, and `UNION ALL` is not expressible in
--     PostgREST.
--
-- Nothing here computes money. The function returns rows; the signed effect
-- still comes from `effectOnAccount()` on the client, mirroring the
-- `transaction_effects` view, and the balance still comes from
-- `account_balances`. No formula, view or policy is touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Indexes: one per branch of the UNION ALL, in the exact order the keyset
-- walks, so each branch can be answered by an ordered index scan instead of a
-- sort. Partial on `is_archived = false` because the ledger never shows an
-- archived row and the predicate is constant for this query.
--
-- `create index if not exists` and no `drop`: the existing indexes stay. They
-- serve other queries, and deciding they are redundant needs EXPLAIN against
-- real data, not an assumption.
-- ---------------------------------------------------------------------------
create index if not exists transactions_ledger_source_idx
  on public.transactions (
    household_id,
    account_id,
    occurred_at desc,
    created_at desc,
    id desc
  )
  where is_archived = false;

create index if not exists transactions_ledger_destination_idx
  on public.transactions (
    household_id,
    to_account_id,
    occurred_at desc,
    created_at desc,
    id desc
  )
  where is_archived = false and to_account_id is not null;

-- ---------------------------------------------------------------------------
-- One page of an account's ledger, newest first.
--
-- Ordering is TOTAL — `occurred_at` (a date, so many rows share one),
-- `created_at` (an import writes a batch in one statement, so it repeats too),
-- then `id` (the primary key, which closes it). Without the third key a page
-- boundary could shift between reads and silently skip or repeat a row.
--
-- The caller asks for `p_limit + 1`: the extra row is a SENTINEL that proves
-- more history exists. It is returned like any other row and the client drops
-- it — that is how `BoundedList.isTruncated` stays measured rather than
-- guessed, and it is why this function does no `count`.
--
-- `security invoker`: RLS on `public.transactions` stays in force and is the
-- real isolation boundary. A forged cursor cannot cross households — the
-- policy already restricts every row to the caller's household memberships.
-- The explicit membership check below is defence in depth and a clearer error
-- than an empty page.
-- ---------------------------------------------------------------------------
create or replace function public.list_account_ledger_page(
  p_household_id uuid,
  p_account_id uuid,
  p_limit integer default 100,
  p_cursor_occurred_at date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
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
begin
  if v_uid is null then
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null or p_account_id is null then
    raise exception 'household and account are required'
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

  -- The cap is enforced HERE, not only in the client: a caller asking for
  -- 100000 rows gets 100. `least`/`greatest` normalise rather than refuse,
  -- which keeps a harmless out-of-range value from becoming an error page.
  v_limit := least(greatest(coalesce(p_limit, 100), 1), 100);

  -- Membership check. RLS would already return zero rows for a household the
  -- caller is not in; this turns that silence into an explicit refusal.
  if not exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household'
      using errcode = '42501';
  end if;

  -- The account must belong to the household being asked about, so a valid
  -- household id cannot be paired with someone else's account id.
  if not exists (
    select 1
    from public.accounts a
    where a.id = p_account_id
      and a.household_id = p_household_id
  ) then
    raise exception 'account does not belong to this household'
      using errcode = '42501';
  end if;

  return query
  with page as (
    -- Branch 1 — the account is the SOURCE leg.
    (
      select
        t.id, t.type, t.status, t.source, t.account_id, t.category_id,
        t.amount, t.currency, t.to_account_id, t.to_amount, t.to_currency,
        t.merchant, t.description, t.occurred_at, t.created_at,
        t.base_amount, t.is_archived
      from public.transactions t
      where t.household_id = p_household_id
        and t.is_archived = false
        and t.account_id = p_account_id
        and (
          p_cursor_id is null
          or (t.occurred_at, t.created_at, t.id)
             < (p_cursor_occurred_at, p_cursor_created_at, p_cursor_id)
        )
      order by t.occurred_at desc, t.created_at desc, t.id desc
      limit v_limit + 1
    )
    union all
    -- Branch 2 — the account is the DESTINATION leg of a transfer.
    --
    -- `union all`, never `union`: deduplication would be a silent, sorting
    -- operation, and it is not needed. The `transactions_transfer_shape`
    -- constraint requires `to_account_id <> account_id`, so no single row can
    -- satisfy both branches for the same account. A transfer therefore appears
    -- exactly once in this account's ledger, carrying that account's own leg.
    (
      select
        t.id, t.type, t.status, t.source, t.account_id, t.category_id,
        t.amount, t.currency, t.to_account_id, t.to_amount, t.to_currency,
        t.merchant, t.description, t.occurred_at, t.created_at,
        t.base_amount, t.is_archived
      from public.transactions t
      where t.household_id = p_household_id
        and t.is_archived = false
        and t.to_account_id = p_account_id
        and (
          p_cursor_id is null
          or (t.occurred_at, t.created_at, t.id)
             < (p_cursor_occurred_at, p_cursor_created_at, p_cursor_id)
        )
      order by t.occurred_at desc, t.created_at desc, t.id desc
      limit v_limit + 1
    )
  )
  -- Each branch is capped at `v_limit + 1`, so the union holds at most
  -- `2 * (v_limit + 1)` rows; ordering and the final cap are applied to the
  -- union, which is what makes the merged result correct.
  select
    page.id, page.type, page.status, page.source, page.account_id,
    page.category_id, page.amount, page.currency, page.to_account_id,
    page.to_amount, page.to_currency, page.merchant, page.description,
    page.occurred_at, page.created_at, page.base_amount, page.is_archived
  from page
  order by page.occurred_at desc, page.created_at desc, page.id desc
  limit v_limit + 1;
end;
$$;

-- Least privilege on the exact signature. `anon` gets nothing: an
-- unauthenticated caller has no household and no ledger.
revoke all on function public.list_account_ledger_page(
  uuid, uuid, integer, date, timestamptz, uuid
) from public, anon;

grant execute on function public.list_account_ledger_page(
  uuid, uuid, integer, date, timestamptz, uuid
) to authenticated;

comment on function public.list_account_ledger_page(
  uuid, uuid, integer, date, timestamptz, uuid
) is
  'Gate 9b-e-b — one keyset page of an account''s ledger, newest first, '
  'ordered by (occurred_at, created_at, id) desc. Returns limit + 1 rows so '
  'the caller can detect truncation from a sentinel instead of a count. '
  'Both transfer legs are covered by a UNION ALL; the '
  'transactions_transfer_shape constraint (to_account_id <> account_id) '
  'guarantees no row can appear twice for one account. security invoker: RLS '
  'remains the isolation boundary.';
